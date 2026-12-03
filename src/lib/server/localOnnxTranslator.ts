import fs from 'node:fs';
import path from 'node:path';
import type { DialectStyle } from '$lib/shared/dialectCheck';
import {
	buildCausalSftMessages,
	cleanModelTranslation,
	formatByT5Input,
	inferLocalModelArch,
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

let cachedPipeline: AnyPipeline | null = null;
let cachedKey = '';
let loadingPromise: Promise<AnyPipeline> | null = null;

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

async function ensureServerPipeline(cfg: LocalOnnxConfig): Promise<AnyPipeline> {
	if (!cfg.enabled || !cfg.modelId || !cfg.arch) {
		throw new Error('Lokales ONNX-Modell ist nicht konfiguriert.');
	}

	const key = `${cfg.modelId}|${cfg.arch}|${cfg.dtype}`;
	if (cachedPipeline && cachedKey === key) {
		return cachedPipeline;
	}

	if (loadingPromise && cachedKey === key) {
		return loadingPromise;
	}

	cachedKey = key;
	loadingPromise = (async () => {
		const { env, pipeline } = await import('@huggingface/transformers');
		env.cacheDir = cfg.cacheDir;
		env.allowLocalModels = cfg.isLocalPath;
		env.allowRemoteModels = !cfg.isLocalPath;

		const task = cfg.arch === 'byt5' ? 'text2text-generation' : 'text-generation';
		const modelRef = cfg.isLocalPath ? path.resolve(cfg.modelId!) : cfg.modelId!;

		console.log(
			`[bebbisch] Lade lokales ONNX-Modell auf CPU (${cfg.arch}, dtype=${cfg.dtype}): ${modelRef}`
		);

		const pipe = (await pipeline(task, modelRef, {
			dtype: cfg.dtype as 'q8' | 'q4' | 'fp32' | 'fp16',
			device: 'cpu'
		})) as unknown as AnyPipeline;

		cachedPipeline = pipe;
		return pipe;
	})().catch((err) => {
		loadingPromise = null;
		cachedPipeline = null;
		throw err;
	});

	return loadingPromise;
}

/**
 * Translates text 100% locally on the server CPU using our own quantized ONNX model
 * (supports both ByT5 Seq2Seq and fine-tuned Qwen3/Edge CausalLM architectures).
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

	const pipe = await ensureServerPipeline(cfg);
	const sentences = splitSentencesForModel(params.text);
	const translatedParts: string[] = [];

	for (const sentence of sentences) {
		if (cfg.arch === 'byt5') {
			const input = formatByT5Input(sentence, params.direction, params.style);
			const out = await pipe(input, {
				max_new_tokens: 220,
				num_beams: 2,
				do_sample: false
			});
			const first = Array.isArray(out) ? out[0] : out;
			const raw = String(
				(first as { generated_text?: string; translation_text?: string })?.generated_text ??
					(first as { translation_text?: string })?.translation_text ??
					''
			);
			translatedParts.push(cleanModelTranslation(raw));
		} else {
			const messages = buildCausalSftMessages(sentence, params.direction, params.style);
			const out = await pipe(messages, {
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
