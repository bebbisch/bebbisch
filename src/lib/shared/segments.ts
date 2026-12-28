import {
	cleanModelTranslation,
	decodeByT5,
	formatByT5Input,
	isCollapsedTranslation,
	restoreLenitedProperNames,
	splitSentencesForModel
} from './localModelProtocol.ts';
import type { DialectStyle } from './dialectCheck.ts';

export type ModelInput = {
	text: string;
	style: DialectStyle;
	direction: 'de-to-bs' | 'bs-to-de';
};
export type ModelOutput = { translation: string; warnings: string[]; retried: boolean };
export type ByT5Runner = (input: string) => Promise<string | null>;
const encoder = new TextEncoder();
const size = (s: string) => encoder.encode(s).length;

export function readGenerated(ids: ArrayLike<bigint | number>): string | null {
	if (!Array.from(ids, Number).includes(1)) return null;
	const decoded = decodeByT5(ids);
	return decoded.includes('\uFFFD') ? null : decoded;
}

const literals =
	/https?:\/\/[^\s<>]*[^\s<>.!?,;:]|[\p{L}\d._%+-]+@[\p{L}\d.-]+\.\p{L}+|(?<![\p{L}\d])(?:[\p{L}]+[-_/])?[\p{L}]*\d+(?:[:.,/’'\-]\d+)*(?:[\p{L}\d_-]+)?%?/giu;
export function sameLiterals(src: string, out: string): boolean {
	return JSON.stringify(src.match(literals) ?? []) === JSON.stringify(out.match(literals) ?? []);
}

type Segment = { text: string; literal: boolean };
function pieces(line: string, limit: number): Segment[] {
	// Prefer conjunctions over cuts inside noun phrases in long clauses.
	if (size(line) > limit) {
		const candidates = [
			...line.matchAll(/(?<=[,;:])\s+|\s+(?=(?:und|oder|aber|obwohl|weil|un|aaber|will|wyll)\s)/giu)
		];
		const gap = candidates
			.filter(
				(g) =>
					size(line.slice(0, g.index)) <= limit &&
					g.index >= 20 &&
					!/\b(?:und|oder|aber)\s*$/i.test(line.slice(0, g.index))
			)
			.at(-1);
		if (gap)
			return [
				...pieces(line.slice(0, gap.index), limit),
				{ text: gap[0], literal: true },
				...pieces(line.slice(gap.index + gap[0].length), limit)
			];
	}

	const output: Segment[] = [];
	let buffer = '';
	const flush = () => {
		if (buffer) output.push({ text: buffer, literal: false });
		buffer = '';
	};
	for (const token of line.match(/\s+|\S+/g) ?? []) {
		if (/^\s+$/.test(token)) {
			if (token !== ' ' || !buffer || (size(buffer) >= limit / 2 && /[,;:–—]$/.test(buffer))) {
				flush();
				output.push({ text: token, literal: true });
			} else buffer += token;
		} else {
			if (size(buffer + token) > limit) {
				const gap = buffer.endsWith(' ');
				buffer = buffer.trimEnd();
				flush();
				if (gap) output.push({ text: ' ', literal: true });
			}
			if (size(token) > limit) output.push({ text: token, literal: true });
			else buffer += token;
		}
	}
	flush();
	return output;
}

export function planSegments(text: string, budget = 136): Segment[] {
	const output: Segment[] = [];
	let offset = 0;
	for (const line of text.split(/\r?\n/)) {
		for (const sentence of splitSentencesForModel(line)) {
			const pos = text.indexOf(sentence, offset);
			if (pos < offset) return pieces(text, budget);
			if (pos > offset) output.push({ text: text.slice(offset, pos), literal: true });
			output.push(...pieces(sentence, budget));
			offset = pos + sentence.length;
		}
	}
	if (offset < text.length) output.push({ text: text.slice(offset), literal: true });
	return output;
}

function looping(src: string, out: string) {
	const words = out.toLowerCase().split(/\s+/);
	const seen = new Set<string>();
	for (let i = 3; i < words.length; i++) {
		const span = words.slice(i - 3, i + 1).join(' ');
		if (seen.has(span) && src.toLowerCase().split(span).length < 3) return true;
		seen.add(span);
	}
	return false;
}

// Preserve a number together with its unit and the referenced object. Otherwise
// generation can keep both numbers but discard the destination in between.
const references =
	/(?<!\p{L})(?:(?:um|am)\s+)?\d{1,2}:\d{2}(?:\s+(?:Uhr|Uur))?|(?<!\p{L})(?:(?:beim|bim|bym|auf|uf|uff)\s+)?(?:Brunn(?:en|e)|Brunne|Gleis|Gläis|Glais|Bus|Linie|Tram|Dram|Haus|Huus|Zimmer|Platz|Tor)(?:\s+(?:Nummer|Nummere|Nr\.?))?\s+\d+\p{L}?(?![\p{L}\d])/giu;
function referenceForm(value: string, p: ModelInput) {
	if (p.direction === 'bs-to-de')
		return value
			.replace(/^am /i, 'um ')
			.replace(/^(bim|bym) /i, 'beim ')
			.replace(/^uff? /i, 'auf ')
			.replace(/\bBrunne\b/i, 'Brunnen')
			.replace(/Gl[äa]is/iu, 'Gleis')
			.replace(/\bUur\b/, 'Uhr')
			.replace(/\bDram\b/, 'Tram')
			.replace(/\bHuus\b/, 'Haus');
	const trad = p.style === 'traditional';
	return value
		.replace(/^beim /i, trad ? 'bym ' : 'bim ')
		.replace(/^auf /i, trad ? 'uff ' : 'uf ')
		.replace(/\bBrunnen\b/, 'Brunne')
		.replace(/\bGleis\b/, trad ? 'Glais' : 'Gläis')
		.replace(/\bHaus\b/, 'Huus')
		.replace(/\bTram\b/, trad ? 'Dram' : 'Tram')
		.replace(/\bUhr\b/, trad ? 'Uur' : 'Uhr');
}

export async function translateSegments(
	params: ModelInput,
	run: ByT5Runner,
	signal?: AbortSignal,
	byt5 = true
): Promise<ModelOutput> {
	const warnings = new Set<string>();
	let retried = false;
	const prefix = formatByT5Input('', params.direction, params.style);
	// Leave room for target expansion within 220 generated bytes.
	const limit = Math.min(92, 319 - size(prefix));
	const keep = (original: string) => {
		if (original.trim() && original.match(literals)?.join('') !== original) {
			warnings.add(
				'Unübersetzt übernommen: «' + original.slice(0, 48) + (original.length > 48 ? '…' : '') + '»'
			);
		}
		return original;
	};
	async function translate(part: string, depth = 0): Promise<string> {
		signal?.throwIfAborted();
		if (!part.trim() || !/\p{L}/u.test(part) || part.match(literals)?.[0] === part) return part;
		const generated = await run(byt5 ? formatByT5Input(part, params.direction, params.style) : part);
		signal?.throwIfAborted();
		const candidate = generated && cleanModelTranslation(generated);
		if (
			candidate &&
			!looping(part, candidate) &&
			!isCollapsedTranslation(part, candidate) &&
			sameLiterals(part, candidate) &&
			candidate.length >= part.length * 0.48
		) {
			return params.direction === 'de-to-bs' ? restoreLenitedProperNames(part, candidate) : candidate;
		}
		if (depth >= 3) return keep(part);
		// If the model alters a number or ID, translate around the original literals.
		if (part.match(literals)) {
			retried = true;
			let end = 0,
				result = '';
			const fragment = async (s: string) => {
				const trimmed = s.replace(/^[\s.,:;!?]+|[\s.,:;!?]+$/gu, '');
				if (!trimmed) return s;
				const translated = await translate(trimmed, depth + 1);
				return s.replace(trimmed, () => translated);
			};
			for (const match of part.matchAll(literals)) {
				result += (await fragment(part.slice(end, match.index))) + match[0];
				end = match.index + match[0].length;
			}
			return result + (await fragment(part.slice(end)));
		}
		const gaps = [...part.matchAll(/\s+/g)];
		if (!gaps.length) return keep(part);
		retried = true;
		const mid = gaps[Math.floor(gaps.length / 2)];
		return (
			(await translate(part.slice(0, mid.index), depth + 1)) +
			mid[0] +
			(await translate(part.slice(mid.index + mid[0].length), depth + 1))
		);
	}
	async function chunk(value: string) {
		let out = '';
		const body = value.replace(/^[\s.,:;!?]+/, '').trimEnd();
		if (!body) return value;
		for (const item of planSegments(body, limit)) {
			signal?.throwIfAborted();
			if (item.literal) {
				out += keep(item.text);
				continue;
			}
			const punctuation = item.text.match(/[,.!?;:]+$/)?.[0] ?? '';
			const target = await translate(item.text);
			out += target.replace(/[,.!?;:]+$/, '') + punctuation;
		}
		return value.replace(body, () => out);
	}
	let translation = '',
		offset = 0;
	for (const match of params.text.matchAll(references)) {
		signal?.throwIfAborted();
		const before = params.text.slice(offset, match.index);
		let target = referenceForm(match[0], params);
		if (/^\p{Lu}/u.test(match[0])) target = target[0].toUpperCase() + target.slice(1);
		translation += (await chunk(before)) + target;
		offset = match.index + match[0].length;
	}
	translation += await chunk(params.text.slice(offset));
	return { translation, warnings: [...warnings], retried };
}
