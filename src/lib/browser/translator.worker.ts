import { env, pipeline } from '@huggingface/transformers';
import {
	buildCausalSftMessages,
	cleanModelTranslation,
	formatByT5Input,
	inferLocalModelArch,
	splitSentencesForModel,
	type LocalModelArch
} from '$lib/shared/localModelProtocol';

// Always fetch quantized ONNX models from Hugging Face Hub and cache them in Browser Cache API
env.allowLocalModels = false;
env.useBrowserCache = true;

// Default compact open-weight ONNX model until our own fine-tuned `bebbisch/bebbisch-mt-v1-onnx`
// is published and configured via BROWSER_ONNX_MODEL / LOCAL_ONNX_MODEL.
const DEFAULT_MODEL_ID = 'onnx-community/Qwen2.5-0.5B-Instruct';

type AnyPipeline = (input: unknown, options?: Record<string, unknown>) => Promise<unknown>;

let activePipe: AnyPipeline | null = null;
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

async function ensureModel(modelId = DEFAULT_MODEL_ID, explicitArch?: string) {
	const resolvedModelId = modelId?.trim() || DEFAULT_MODEL_ID;
	const resolvedArch = inferLocalModelArch(resolvedModelId, explicitArch);

	if (activePipe && activeModelId === resolvedModelId && activeArch === resolvedArch) {
		return activePipe;
	}

	activeDevice = await detectDevice();
	activeModelId = resolvedModelId;
	activeArch = resolvedArch;

	const task = resolvedArch === 'byt5' ? 'text2text-generation' : 'text-generation';
	const dtype = resolvedArch === 'byt5' ? 'q8' : 'q4';

	self.postMessage({
		type: 'status',
		status: 'loading',
		device: activeDevice,
		modelId: resolvedModelId,
		message: `Lade lokales Modell (${activeDevice.toUpperCase()}) in den Browser-Cache...`
	});

	const loadWithDevice = async (device: 'webgpu' | 'wasm') => {
		const pipe = await pipeline(task, resolvedModelId, {
			device,
			dtype,
			progress_callback: (progress: Record<string, unknown>) => {
				self.postMessage({
					type: 'progress',
					device,
					progress
				});
			}
		});
		return pipe as unknown as AnyPipeline;
	};

	try {
		activePipe = await loadWithDevice(activeDevice);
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
			activePipe = await loadWithDevice('wasm');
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

	return activePipe;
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
			const pipe = await ensureModel(data.modelId ?? activeModelId, data.arch);
			let translation = '';

			if (activeArch === 'byt5') {
				// Dedicated own ByT5 byte-level Seq2Seq model: sentence-by-sentence with zero prompt overhead
				const sentences = splitSentencesForModel(data.text);
				const parts: string[] = [];
				for (const sentence of sentences) {
					const input = formatByT5Input(sentence, data.direction, data.style);
					const output = await pipe(input, {
						max_new_tokens: 220,
						num_beams: 2,
						do_sample: false
					});
					const first = Array.isArray(output) ? output[0] : output;
					const raw = String(
						(first as { generated_text?: string; translation_text?: string })?.generated_text ??
							(first as { translation_text?: string })?.translation_text ??
							''
					);
					parts.push(cleanModelTranslation(raw));
				}
				translation = parts.filter(Boolean).join(' ').trim();
			} else if (activeArch === 'causal-sft') {
				// Dedicated fine-tuned edge SLM (e.g. Qwen3-0.6B SFT+GRPO): ultra-compact prompt
				const messages = buildCausalSftMessages(data.text, data.direction, data.style);
				const output = await pipe(messages, {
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

				const output = await pipe(messages, {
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
