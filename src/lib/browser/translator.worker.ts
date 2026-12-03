import { env, pipeline, type TextGenerationPipeline } from '@huggingface/transformers';

// Always fetch quantized ONNX models from Hugging Face Hub and cache them in Browser Cache API
env.allowLocalModels = false;
env.useBrowserCache = true;

// Compact open-weight ONNX model suitable for browser proof-of-concept.
// Later this can be swapped to our own fine-tuned `bebbisch/bebbisch-translator-onnx` model!
const DEFAULT_MODEL_ID = 'onnx-community/Qwen2.5-0.5B-Instruct';

let generator: TextGenerationPipeline | null = null;
let activeDevice: 'webgpu' | 'wasm' = 'wasm';
let activeModelId = DEFAULT_MODEL_ID;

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

async function ensureModel(modelId = DEFAULT_MODEL_ID) {
	if (generator && activeModelId === modelId) {
		return generator;
	}

	activeDevice = await detectDevice();
	activeModelId = modelId;

	self.postMessage({
		type: 'status',
		status: 'loading',
		device: activeDevice,
		modelId,
		message: `Lade lokales Modell (${activeDevice.toUpperCase()}) in den Browser-Cache...`
	});

	const loadWithDevice = async (device: 'webgpu' | 'wasm') => {
		const pipe = await pipeline('text-generation', modelId, {
			device,
			dtype: 'q4',
			progress_callback: (progress: Record<string, unknown>) => {
				self.postMessage({
					type: 'progress',
					device,
					progress
				});
			}
		});
		return pipe as TextGenerationPipeline;
	};

	try {
		generator = await loadWithDevice(activeDevice);
	} catch {
		// If WebGPU shader/adapter fails on a specific GPU, gracefully fall back to WASM
		if (activeDevice === 'webgpu') {
			activeDevice = 'wasm';
			self.postMessage({
				type: 'status',
				status: 'loading',
				device: 'wasm',
				modelId,
				message: 'WebGPU nicht verfügbar – wechsle automatisch auf WebAssembly (WASM)...'
			});
			generator = await loadWithDevice('wasm');
		} else {
			throw new Error('Modell konnte im Browser nicht geladen werden.');
		}
	}

	self.postMessage({
		type: 'status',
		status: 'ready',
		device: activeDevice,
		modelId,
		message: `Lokal bereit (${activeDevice.toUpperCase()})`
	});

	return generator;
}

self.addEventListener('message', async (event: MessageEvent) => {
	const data = event.data as
		| { type: 'preload'; modelId?: string }
		| {
				type: 'translate';
				id: string;
				text: string;
				direction: 'de-to-bs' | 'bs-to-de';
				style: 'modern' | 'traditional';
				glossary?: Array<{ de: string; bsModern: string; bsTraditional: string }>;
				examples?: Array<{ de: string; bsModern: string; bsTraditional: string }>;
		  };

	try {
		if (data.type === 'preload') {
			await ensureModel(data.modelId ?? DEFAULT_MODEL_ID);
			return;
		}

		if (data.type === 'translate') {
			const pipe = await ensureModel();

			const glossaryBlock = (data.glossary ?? [])
				.slice(0, 10)
				.map(
					(g) =>
						`- ${g.de} => Modern: ${g.bsModern} | Traditionell: ${g.bsTraditional}`
				)
				.join('\n');

			const exampleBlock = (data.examples ?? [])
				.slice(0, 4)
				.map(
					(e) =>
						`DE: ${e.de}\nModernes Baslerdütsch: ${e.bsModern}\nTraditionelles Baseldytsch: ${e.bsTraditional}`
				)
				.join('\n\n');

			const targetLabel =
				data.direction === 'bs-to-de'
					? 'Schweizer Standarddeutsch (ohne ß, immer ss; hanis=habe ich es, ases=dass es, sott=sollte, längt=reicht, 20h/am 20i=um 20 Uhr)'
					: data.style === 'traditional'
						? 'traditionelles Baseldytsch (Entrundung ü→y/i, ö→e, üe→ie; k-Anlaut wie Kind/Kunnsch/Kuchi; Lenisierung Daag/Disch/Dram; nit/kai/hän/goot)'
						: 'modernes Baslerdütsch (heutige Basler Alltagssprache: nid/nit, goht, hän, hesch, sii/gsii, kein Zürcher nöd/gaht/händ)';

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

			let translation = '';
			if (typeof generated === 'string') {
				translation = generated.trim();
			} else if (Array.isArray(generated)) {
				const lastMsg = generated[generated.length - 1] as { content?: string } | undefined;
				translation = String(lastMsg?.content ?? '').trim();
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
