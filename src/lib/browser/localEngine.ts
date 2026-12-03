export type LocalEngineState = 'idle' | 'loading' | 'ready' | 'error';

export interface LocalEngineCallbacks {
	modelId?: string;
	arch?: string;
	onStatus?: (info: {
		state: LocalEngineState;
		device?: 'webgpu' | 'wasm';
		modelId?: string;
		message?: string;
		percent?: number;
	}) => void;
}

export class LocalBrowserTranslator {
	private worker: Worker | null = null;
	private pending = new Map<
		string,
		{
			resolve: (res: { translation: string; device: 'webgpu' | 'wasm'; modelId: string }) => void;
			reject: (err: Error) => void;
		}
	>();
	private callbacks: LocalEngineCallbacks;

	constructor(callbacks: LocalEngineCallbacks = {}) {
		this.callbacks = callbacks;
	}

	private ensureWorker(): Worker {
		if (!this.worker) {
			this.worker = new Worker(new URL('./translator.worker.ts', import.meta.url), {
				type: 'module'
			});

			this.worker.addEventListener('message', (event: MessageEvent) => {
				const msg = event.data;
				if (msg.type === 'status') {
					this.callbacks.onStatus?.({
						state: msg.status,
						device: msg.device,
						modelId: msg.modelId,
						message: msg.message,
						percent: msg.status === 'ready' ? 100 : undefined
					});
				} else if (msg.type === 'progress') {
					const pct =
						typeof msg.progress?.progress === 'number'
							? Math.round(msg.progress.progress)
							: undefined;
					const file = typeof msg.progress?.file === 'string' ? msg.progress.file : '';
					this.callbacks.onStatus?.({
						state: 'loading',
						device: msg.device,
						percent: pct,
						message: file ? `Lade ${file}${pct !== undefined ? ` (${pct}%)` : ''}...` : undefined
					});
				} else if (msg.type === 'result' && msg.id) {
					const req = this.pending.get(msg.id);
					if (req) {
						this.pending.delete(msg.id);
						req.resolve({
							translation: msg.translation,
							device: msg.device,
							modelId: msg.modelId
						});
					}
				} else if (msg.type === 'error') {
					this.callbacks.onStatus?.({
						state: 'error',
						message: msg.error
					});
					if (msg.id) {
						const req = this.pending.get(msg.id);
						if (req) {
							this.pending.delete(msg.id);
							req.reject(new Error(msg.error));
						}
					}
				}
			});
		}
		return this.worker;
	}

	preload(): void {
		const w = this.ensureWorker();
		w.postMessage({
			type: 'preload',
			modelId: this.callbacks.modelId,
			arch: this.callbacks.arch
		});
	}

	translate(params: {
		text: string;
		direction: 'de-to-bs' | 'bs-to-de';
		style: 'modern' | 'traditional';
		glossary?: Array<{ de: string; bsModern: string; bsTraditional: string }>;
		examples?: Array<{ de: string; bsModern: string; bsTraditional: string }>;
	}): Promise<{ translation: string; device: 'webgpu' | 'wasm'; modelId: string }> {
		const w = this.ensureWorker();
		const id = crypto.randomUUID();
		return new Promise((resolve, reject) => {
			this.pending.set(id, { resolve, reject });
			w.postMessage({
				type: 'translate',
				id,
				modelId: this.callbacks.modelId,
				arch: this.callbacks.arch,
				...params
			});
		});
	}

	destroy(): void {
		this.worker?.terminate();
		this.worker = null;
		this.pending.clear();
	}
}
