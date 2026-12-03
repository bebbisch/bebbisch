import { AutoModelForSeq2SeqLM, Tensor, env, pipeline } from '@huggingface/transformers';
import {
	buildCausalSftMessages,
	cleanModelTranslation,
	decodeByT5,
	encodeByT5,
	formatByT5Input,
	inferLocalModelArch,
	isCollapsedTranslation,
	restoreLenitedProperNames,
	splitClausesForRetry,
	splitSentencesForModel,
	type LocalModelArch
} from '$lib/shared/localModelProtocol';

// Always fetch quantized ONNX models from Hugging Face Hub and cache them in Browser Cache API
env.allowLocalModels = false;
env.useBrowserCache = true;

// Default own fine-tuned ByT5-small ONNX INT8 model (Apache 2.0 weights + CC BY-SA 4.0 data).
// Can be overridden via BROWSER_ONNX_MODEL / LOCAL_ONNX_MODEL.
const DEFAULT_MODEL_ID = 'patattzel/bebbisch-mt-v2-onnx';

type AnyPipeline = (input: unknown, options?: Record<string, unknown>) => Promise<unknown>;
type ByT5Runner = (input: string) => Promise<string>;
type BrowserRuntime =
	| { kind: 'byt5'; run: ByT5Runner }
	| { kind: 'causal'; pipe: AnyPipeline };

let activeRuntime: BrowserRuntime | null = null;
let activeDevice: 'webgpu' | 'wasm' = 'wasm';
let activeModelId = DEFAULT_MODEL_ID;
let activeArch: LocalModelArch = inferLocalModelArch(DEFAULT_MODEL_ID);

async function detectDevice(): Promise<'webgpu' | 'wasm'> {
	try {
		const nav = self.navigator as Navigator & {
			gpu?: { requestAdapter: () => Promise<unknown | null> };
		};
		if (nav?.gpu) {
			const adapter = await nav.gpu.requestAdapter();
			if (adapter) return 'webgpu';
		}
	} catch {
		// Fall back cleanly to WebAssembly
	}
	return 'wasm';
}

async function ensureModel(modelId = DEFAULT_MODEL_ID, explicitArch?: string): Promise<BrowserRuntime> {
	const resolvedModelId = modelId?.trim() || DEFAULT_MODEL_ID;
	const resolvedArch = inferLocalModelArch(resolvedModelId, explicitArch);

	if (activeRuntime && activeModelId === resolvedModelId && activeArch === resolvedArch) {
		return activeRuntime;
	}

	activeDevice = await detectDevice();
	activeModelId = resolvedModelId;
	activeArch = resolvedArch;

	const dtype = resolvedArch === 'byt5' ? 'q8' : 'q4';

	self.postMessage({
		type: 'status',
		status: 'loading',
		device: activeDevice,
		modelId: resolvedModelId,
		message: `Lade lokales Modell (${activeDevice.toUpperCase()}) in den Browser-Cache...`
	});

	const loadWithDevice = async (device: 'webgpu' | 'wasm'): Promise<BrowserRuntime> => {
		const progress_callback = (progress: Record<string, unknown>) => {
			self.postMessage({
				type: 'progress',
				device,
				progress
			});
		};

		if (resolvedArch === 'byt5') {
			const model = await AutoModelForSeq2SeqLM.from_pretrained(resolvedModelId, {
				device,
				dtype,
				progress_callback
			});

			const run: ByT5Runner = async (input: string) => {
				const { inputIds, attentionMask } = encodeByT5(input, 320);
				const inputTensor = new Tensor('int64', inputIds, [1, inputIds.length]);
				const maskTensor = new Tensor('int64', attentionMask, [1, attentionMask.length]);
				const output = (await model.generate({
					inputs: inputTensor,
					attention_mask: maskTensor,
					max_new_tokens: 220,
					num_beams: 2,
					do_sample: false
				})) as { data?: ArrayLike<number | bigint>; tolist?: () => unknown[] };

				if (output?.data) {
					return decodeByT5(output.data);
				}
				const rows = output?.tolist?.();
				if (Array.isArray(rows) && Array.isArray(rows[0])) {
					return decodeByT5(rows[0] as Array<number | bigint>);
				}
				return '';
			};

			return { kind: 'byt5', run };
		}

		const pipe = await pipeline('text-generation', resolvedModelId, {
			device,
			dtype,
			progress_callback
		});
		return { kind: 'causal', pipe: pipe as unknown as AnyPipeline };
	};

	try {
		activeRuntime = await loadWithDevice(activeDevice);
	} catch {
		// If WebGPU shader/adapter fails on a specific GPU, gracefully fall back to WASM
		if (activeDevice === 'webgpu') {
			activeDevice = 'wasm';
			self.postMessage({
				type: 'status',
				status: 'loading',
				device: 'wasm',
				modelId: resolvedModelId,
				message: 'WebGPU nicht verfügbar – wechsle automatisch auf WebAssembly (WASM)...'
			});
			activeRuntime = await loadWithDevice('wasm');
		} else {
			throw new Error('Modell konnte im Browser nicht geladen werden.');
		}
	}

	self.postMessage({
		type: 'status',
		status: 'ready',
		device: activeDevice,
		modelId: resolvedModelId,
		message: `Lokal bereit (${activeDevice.toUpperCase()})`
	});

	return activeRuntime;
}

self.addEventListener('message', async (event: MessageEvent) => {
	const data = event.data as
		| { type: 'preload'; modelId?: string; arch?: string }
		| {
				type: 'translate';
				id: string;
				text: string;
				direction: 'de-to-bs' | 'bs-to-de';
				style: 'modern' | 'traditional';
				modelId?: string;
				arch?: string;
				glossary?: Array<{ de: string; bsModern: string; bsTraditional: string }>;
				examples?: Array<{ de: string; bsModern: string; bsTraditional: string }>;
		  };

	try {
		if (data.type === 'preload') {
			await ensureModel(data.modelId ?? activeModelId, data.arch);
			return;
		}

		if (data.type === 'translate') {
			const runtime = await ensureModel(data.modelId ?? activeModelId, data.arch);
			let translation = '';

			if (runtime.kind === 'byt5') {
				// Dedicated own ByT5 byte-level Seq2Seq model: sentence-by-sentence with collapse guard
				const sentences = splitSentencesForModel(data.text);
				const parts: string[] = [];
				for (const sentence of sentences) {
					const input = formatByT5Input(sentence, data.direction, data.style);
					let candidate = cleanModelTranslation(await runtime.run(input));
					if (isCollapsedTranslation(sentence, candidate)) {
						const clauses = splitClausesForRetry(sentence);
						if (clauses.length > 1) {
							let rebuilt = '';
							for (const clause of clauses) {
								const cInput = formatByT5Input(clause.text, data.direction, data.style);
								const cOut = cleanModelTranslation(await runtime.run(cInput));
								rebuilt +=
									(isCollapsedTranslation(clause.text, cOut) ? clause.text : cOut) + clause.joiner;
							}
							candidate = rebuilt.trim();
						}
						if (isCollapsedTranslation(sentence, candidate)) {
							candidate = sentence;
						}
					}
					if (data.direction === 'de-to-bs') {
						candidate = restoreLenitedProperNames(sentence, candidate);
					}
					parts.push(candidate);
				}
				translation = parts.filter(Boolean).join(' ').trim();
			} else if (activeArch === 'causal-sft') {
				// Dedicated fine-tuned edge SLM (e.g. Qwen3-0.6B SFT+GRPO): ultra-compact prompt
				const messages = buildCausalSftMessages(data.text, data.direction, data.style);
				const output = await runtime.pipe(messages, {
					max_new_tokens: 140,
					do_sample: false,
					return_full_text: false
				});
				const first = Array.isArray(output) ? output[0] : output;
				const generated = (first as { generated_text?: unknown })?.generated_text;
				let raw = '';
				if (typeof generated === 'string') {
					raw = generated;
				} else if (Array.isArray(generated)) {
					const lastMsg = generated[generated.length - 1] as { content?: string } | undefined;
					raw = String(lastMsg?.content ?? '');
				}
				translation = cleanModelTranslation(raw);
			} else {
				// Generic un-finetuned fallback model: steer via matched glossary + few-shot examples
				const glossaryBlock = (data.glossary ?? [])
					.slice(0, 10)
					.map((g) => `- ${g.de} => Modern: ${g.bsModern} | Traditionell: ${g.bsTraditional}`)
					.join('\n');

				const exampleBlock = (data.examples ?? [])
					.slice(0, 4)
					.map(
						(e) =>
							`DE: ${e.de}\nModernes Baseldütsch: ${e.bsModern}\nTraditionelles Baseldytsch: ${e.bsTraditional}`
					)
					.join('\n\n');

				const targetLabel =
					data.direction === 'bs-to-de'
						? 'Schweizer Standarddeutsch (ohne ß, immer ss; hanis=habe ich es, ases=dass es, sott=sollte, längt=reicht, 20h/am 20i=um 20 Uhr)'
						: data.style === 'traditional'
							? 'traditionelles Baseldytsch (Entrundung ü→y/i, ö→e, üe→ie; k-Anlaut wie Kind/Kunnsch/Kuchi; Lenisierung Daag/Disch/Dram; nit/kai/hän/goot)'
							: 'modernes Baseldütsch (heutige Basler Alltagssprache: nid/nit, goht, hän, hesch, sii/gsii, kein Zürcher nöd/gaht/händ)';

				const messages = [
					{
						role: 'system',
						content: `Du bist ein präziser Übersetzer für Basler Mundart (Bebbisch.ch). Antworte NUR mit der reinen Übersetzung ohne Erklärungen.${glossaryBlock ? `\n\nGlossar:\n${glossaryBlock}` : ''}\n\nBeispiele:\n${exampleBlock}`
					},
					{
						role: 'user',
						content: `Übersetze folgenden Text in ${targetLabel}:\n${data.text}`
					}
				];

				const output = await runtime.pipe(messages, {
					max_new_tokens: 120,
					do_sample: false,
					return_full_text: false
				});

				const first = Array.isArray(output) ? output[0] : output;
				const generated = (first as { generated_text?: unknown })?.generated_text;
				let raw = '';
				if (typeof generated === 'string') {
					raw = generated;
				} else if (Array.isArray(generated)) {
					const lastMsg = generated[generated.length - 1] as { content?: string } | undefined;
					raw = String(lastMsg?.content ?? '');
				}
				translation = cleanModelTranslation(raw);
			}

			self.postMessage({
				type: 'result',
				id: data.id,
				translation,
				device: activeDevice,
				modelId: activeModelId
			});
		}
	} catch (error) {
		self.postMessage({
			type: 'error',
			id: 'id' in data ? data.id : undefined,
			error: error instanceof Error ? error.message : 'Unbekannter Fehler im Browser-Modell.'
		});
	}
});
