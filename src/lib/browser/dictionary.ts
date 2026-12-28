import type { GlossaryLikeEntry, DialectStyle } from '../shared/offlineTranslator';
import { searchOrder } from '../shared/lexicon';

const key = 'bebbisch:dictionary:v2';
export type Snapshot = { version: string; entries: GlossaryLikeEntry[]; date: number };
export function savedDictionary(): Snapshot | undefined {
	try {
		const s = JSON.parse(localStorage.getItem(key) ?? 'null');
		if (s?.version && Array.isArray(s.entries)) return s;
	} catch {
		/* Private browsing may disable persistence. */
	}
}
export async function loadDictionary(signal: AbortSignal) {
	const res = await fetch('/api/dictionary', { signal });
	if (!res.ok) throw new Error('Wörterbuch nicht verfügbar');
	const data: Snapshot = { ...(await res.json()), date: Date.now() };
	signal.throwIfAborted();
	try {
		localStorage.setItem(key, JSON.stringify(data));
	} catch {
		return { ...data, temporary: true };
	}
	return { ...data, temporary: false };
}
export function localSearch(pool: GlossaryLikeEntry[], query: string, type: string) {
	const q = query.trim().toLowerCase();
	return pool
		.filter(
			(e) =>
				(type === 'all' || (type === 'phrase' ? e.entryType === 'phrase' : e.entryType !== 'phrase')) &&
				[
					e.de,
					e.bsModern,
					e.bsTraditional,
					...e.variantsModern,
					...e.variantsTraditional,
					e.notes,
					e.sourceName
				].some((v) => v.toLowerCase().includes(q))
		)
		.sort(
			(a, b) =>
				searchOrder(a, q) - searchOrder(b, q) ||
				b.upvotes - b.downvotes - (a.upvotes - a.downvotes) ||
				a.id - b.id
		);
}
export const voteKey = (id: number, style: DialectStyle, value: string) => JSON.stringify([id, style, value]);
export async function sendVote(id: number, style: DialectStyle, value: string, vote: 'up' | 'down') {
	const res = await fetch('/api/entries/' + id + '/vote', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ vote, style, value })
	});
	const body = await res.json();
	if (!res.ok) throw new Error(body.error ?? 'Abstimmung fehlgeschlagen.');
	return body.entry as GlossaryLikeEntry;
}
