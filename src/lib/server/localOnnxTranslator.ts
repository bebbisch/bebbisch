import fs from 'node:fs';
import path from 'node:path';
import type { DialectStyle } from '$lib/shared/dialectCheck';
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

export interface LocalOnnxConfig {
	enabled: boolean;
	modelId: string | null;
	arch: LocalModelArch | null;
	dtype: string;
	isLocalPath: boolean;
	cacheDir: string;
}

type AnyPipeline = (input: unknown, options?: Record<string, unknown>) => Promise<unknown>;
type ByT5Runner = (input: string) => Promise<string>;
type LoadedRuntime =
	| { kind: 'byt5'; run: ByT5Runner }
	| { kind: 'causal'; pipe: AnyPipeline };

let cachedRuntime: LoadedRuntime | null = null;
let cachedKey = '';
let loadingPromise: Promise<LoadedRuntime> | null = null;

/**
 * Resolves the self-hosted local ONNX server configuration from environment variables.
 * When LOCAL_ONNX_MODEL is unset, zero model weights are loaded (0 MB overhead).
 */
export function getLocalOnnxConfig(): LocalOnnxConfig {
	const modelId = process.env.LOCAL_ONNX_MODEL?.trim() || null;
	if (!modelId) {
		return {
			enabled: false,
			modelId: null,
			arch: null,
			dtype: 'q8',
			isLocalPath: false,
			cacheDir: ''
		};
	}

	const arch = inferLocalModelArch(modelId, process.env.LOCAL_ONNX_ARCH);
	const defaultDtype = arch === 'byt5' ? 'q8' : 'q4';
	const dtype = process.env.LOCAL_ONNX_DTYPE?.trim() || defaultDtype;
	const isLocalPath =
		modelId.startsWith('/') || modelId.startsWith('./') || modelId.startsWith('../');
	const defaultCache = fs.existsSync('/app/data')
		? '/app/data/model-cache'
		: path.resolve('.cache/models');
	const cacheDir = process.env.LOCAL_ONNX_CACHE_DIR?.trim() || defaultCache;

	return {
		enabled: true,
		modelId,
		arch,
		dtype,
		isLocalPath,
		cacheDir
	};
}

export function isLocalOnnxConfigured(): boolean {
	return getLocalOnnxConfig().enabled;
}

async function ensureServerRuntime(cfg: LocalOnnxConfig): Promise<LoadedRuntime> {
	if (!cfg.enabled || !cfg.modelId || !cfg.arch) {
		throw new Error('Lokales ONNX-Modell ist nicht konfiguriert.');
	}

	const key = `${cfg.modelId}|${cfg.arch}|${cfg.dtype}`;
	if (cachedRuntime && cachedKey === key) {
		return cachedRuntime;
	}

	if (loadingPromise && cachedKey === key) {
		return loadingPromise;
	}

	cachedKey = key;
	loadingPromise = (async (): Promise<LoadedRuntime> => {
		const { AutoModelForSeq2SeqLM, Tensor, env, pipeline } = await import(
			'@huggingface/transformers'
		);
		env.cacheDir = cfg.cacheDir;
		env.allowLocalModels = cfg.isLocalPath;
		env.allowRemoteModels = !cfg.isLocalPath;

		const modelRef = cfg.isLocalPath ? path.resolve(cfg.modelId!) : cfg.modelId!;

		console.log(
			`[bebbisch] Lade lokales ONNX-Modell auf CPU (${cfg.arch}, dtype=${cfg.dtype}): ${modelRef}`
		);

		if (cfg.arch === 'byt5') {
			const model = await AutoModelForSeq2SeqLM.from_pretrained(modelRef, {
				dtype: cfg.dtype as 'q8' | 'q4' | 'fp32' | 'fp16',
				device: 'cpu'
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

			cachedRuntime = { kind: 'byt5', run };
			return cachedRuntime;
		}

		const pipe = (await pipeline('text-generation', modelRef, {
			dtype: cfg.dtype as 'q8' | 'q4' | 'fp32' | 'fp16',
			device: 'cpu'
		})) as unknown as AnyPipeline;

		cachedRuntime = { kind: 'causal', pipe };
		return cachedRuntime;
	})().catch((err) => {
		loadingPromise = null;
		cachedRuntime = null;
		throw err;
	});

	return loadingPromise;
}

/**
 * Translates text 100% locally on the server CPU using our own quantized ONNX model
 * (supports both ByT5 Seq2Seq with native UTF-8 byte tokenizer and fine-tuned CausalLM architectures).
 */
export async function translateWithLocalOnnx(params: {
	text: string;
	direction: 'de-to-bs' | 'bs-to-de';
	style: DialectStyle;
}): Promise<{ translation: string; modelName: string; arch: LocalModelArch }> {
	const cfg = getLocalOnnxConfig();
	if (!cfg.enabled || !cfg.modelId || !cfg.arch) {
		throw new Error('LOCAL_ONNX_MODEL ist nicht gesetzt.');
	}

	const runtime = await ensureServerRuntime(cfg);
	const sentences = splitSentencesForModel(params.text);
	const translatedParts: string[] = [];

	for (const sentence of sentences) {
		if (runtime.kind === 'byt5') {
			const input = formatByT5Input(sentence, params.direction, params.style);
			let candidate = cleanModelTranslation(await runtime.run(input));

			if (isCollapsedTranslation(sentence, candidate)) {
				const clauses = splitClausesForRetry(sentence);
				if (clauses.length > 1) {
					let rebuilt = '';
					for (const clause of clauses) {
						const cInput = formatByT5Input(clause.text, params.direction, params.style);
						const cOut = cleanModelTranslation(await runtime.run(cInput));
						rebuilt += (isCollapsedTranslation(clause.text, cOut) ? clause.text : cOut) + clause.joiner;
					}
					candidate = rebuilt.trim();
				}
				if (isCollapsedTranslation(sentence, candidate)) {
					// Preserve original clause rather than returning a hallucinated 1-word collapse
					candidate = sentence;
				}
			}

			if (params.direction === 'de-to-bs') {
				candidate = restoreLenitedProperNames(sentence, candidate);
			}

			translatedParts.push(candidate);
		} else {
			const messages = buildCausalSftMessages(sentence, params.direction, params.style);
			const out = await runtime.pipe(messages, {
				max_new_tokens: 140,
				do_sample: false,
				return_full_text: false
			});
			const first = Array.isArray(out) ? out[0] : out;
			const generated = (first as { generated_text?: unknown })?.generated_text;
			let raw = '';
			if (typeof generated === 'string') {
				raw = generated;
			} else if (Array.isArray(generated)) {
				const last = generated[generated.length - 1] as { content?: string } | undefined;
				raw = String(last?.content ?? '');
			}
			translatedParts.push(cleanModelTranslation(raw));
		}
	}

	return {
		translation: translatedParts.filter(Boolean).join(' ').trim(),
		modelName: cfg.modelId,
		arch: cfg.arch
	};
}
