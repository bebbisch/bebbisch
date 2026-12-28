import type { ModelInput } from './segments.ts';

export type RequestInput = ModelInput & { engine: 'browser' | 'server' };
export const requestKey = ({ engine, direction, style, text }: RequestInput) =>
	JSON.stringify([engine, direction, style, text]);

// Cache only the two direct renderings of the active source, never across modes.
export class TranslationSession<T> {
	private last?: AbortController;
	private cache = new Map<string, T>();
	private group = '';
	invalidate(clear = false) {
		this.last?.abort();
		if (clear) this.cache.clear();
	}
	begin(p: RequestInput) {
		this.invalidate();
		const group = JSON.stringify([p.engine, p.direction, p.text]);
		if (this.group !== group) this.cache.clear();
		this.group = group;
		const key = requestKey(p);
		this.last = new AbortController();
		const signal = this.last.signal;
		return {
			signal,
			cached: this.cache.get(key),
			commit: (current: RequestInput, value: T) => {
				if (signal.aborted || key !== requestKey(current)) return false;
				this.cache.set(key, value);
				return true;
			}
		};
	}
}
