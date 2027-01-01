import { normalizeLookupText } from './alemannicPhonetics.ts';
import type { DialectStyle, GlossaryLikeEntry, TranslationDirection } from './offlineTranslator.ts';

export type Review = 'editorial' | 'community' | 'open';
export type Reviews = Record<string, Review>;
type Form = Pick<
	GlossaryLikeEntry,
	'de' | 'bsModern' | 'bsTraditional' | 'variantsModern' | 'variantsTraditional'
>;
export const formKey = (style: DialectStyle, value: string) => style + ':' + value.trim();
export const reviewLabel = {
	editorial: 'Redaktionell geprüft',
	community: 'Community-bestätigt',
	open: 'Offen'
};
export function reviewOf(
	entry: Form & { status: string; reviews?: Reviews },
	style: DialectStyle,
	value: string
): Review {
	if (!value) return 'open';
	return entry.reviews?.[formKey(style, value)] ?? 'open';
}
export function primary(e: Form, style: DialectStyle) {
	return style === 'modern' ? e.bsModern : e.bsTraditional;
}
export function forms(e: Form, style: DialectStyle) {
	return [primary(e, style), ...(style === 'modern' ? e.variantsModern : e.variantsTraditional)].filter(
		Boolean
	);
}
export function reviewForms(e: Form, state: Review) {
	const reviews: Reviews = {};
	for (const style of ['modern', 'traditional'] as const) {
		for (const value of forms(e, style)) reviews[formKey(style, value)] = state;
	}
	return reviews;
}
export function sourceForms(e: Form, direction: TranslationDirection) {
	return direction === 'de-to-bs' ? [e.de] : [...forms(e, 'modern'), ...forms(e, 'traditional')];
}
export function exactStyle(e: Form, text: string, direction: TranslationDirection, style: DialectStyle) {
	if (direction === 'de-to-bs') return style;
	const n = normalizeLookupText(text);
	return forms(e, style).some((v) => normalizeLookupText(v) === n)
		? style
		: style === 'modern'
			? 'traditional'
			: 'modern';
}

export function searchOrder(e: Form, query: string) {
	const norm = normalizeLookupText(query);
	if (!norm) return 0;
	const base = [e.de, e.bsModern, e.bsTraditional].map(normalizeLookupText);
	if (base.includes(norm)) return 0;
	if ([...e.variantsModern, ...e.variantsTraditional].some((x) => normalizeLookupText(x) === norm)) return 1;
	if (base.some((x) => x.startsWith(norm))) return 2;
	return base.some((x) => x.includes(norm)) ? 3 : 4;
}

// Retrieval can be fuzzy, but a chip must point to a word actually present in this source.
export function wordsInText<T extends GlossaryLikeEntry>(
	text: string,
	direction: TranslationDirection,
	style: DialectStyle,
	entries: T[]
) {
	const sentence = ' ' + normalizeLookupText(text) + ' ';
	const byPosition = new Map<number, { term: T; spelling: string; score: number }>();
	for (const term of entries) {
		if (direction === 'de-to-bs' && !primary(term, style)) continue;
		for (const spelling of sourceForms(term, direction)) {
			const normalized = normalizeLookupText(spelling);
			if (!normalized) continue;
			const position = sentence.indexOf(' ' + normalized + ' ');
			if (position < 0) continue;
			const score = (term.status === 'verified' ? 1000 : 0) + normalized.length;
			const prev = byPosition.get(position);
			if (!prev || score > prev.score) byPosition.set(position, { term, spelling, score });
		}
	}
	const seen = new Set<string>();
	const words: Array<T & { matchedForm: string }> = [];
	for (const [, { term, spelling }] of [...byPosition].sort(([a], [b]) => a - b)) {
		const key = normalizeLookupText(term.de);
		if (seen.has(key)) continue;
		seen.add(key);
		words.push({ ...term, matchedForm: spelling });
	}
	return words;
}

export function cleanLabel(label: string) {
	let out = label.trim().replace(/nícht/gu, 'nicht');
	let prev = '';
	while (out !== prev) {
		prev = out;
		out = out
			.replace(/^[-'"–—\s]+|[-'"↓↑–—\s\u0300-\u036f]+$/gu, '')
			.replace(/^(?:\([a-z0-9]+\)|[IVX]+\.|[a-z]\)|\d+[.)])\s+/iu, '')
			.trim();
	}
	return out;
}
export function cleanVariants(values: string[] = []) {
	return values
		.map((v) => v.trim())
		.filter(
			(v) =>
				Boolean(v) &&
				!isHeading(v) &&
				!/^(?:Plural|Singular|Beispiel|Anmerkung|auch)\s*:|[↓↑]/iu.test(v)
		);
}
export function isHeading(text: string) {
	return /^(?:(?:weitere )?vereinzelte Worttypen(?:\s+bzw\.\s+Varianten)?|sonstige Formen|übrige Formen)$/iu.test(
		text.trim()
	);
}

const SUSPICIOUS_ARTIFACT_RE =
	/^(?:\([a-z0-9]+\)|[IVX]+\.|[a-z]\)|\d+[.)])\s+|^(?:Plural|Singular|Beispiel|Anmerkung|auch)\s*:|\.\.\.|…|[↓↑[\]{}]|(?:^|\s)vereinzelte Worttypen/iu;

export function hasSuspiciousFormArtifacts(entry: Form): boolean {
	const all = [
		entry.de,
		entry.bsModern,
		entry.bsTraditional,
		...(entry.variantsModern ?? []),
		...(entry.variantsTraditional ?? [])
	].filter(Boolean);
	return all.some((v) => isHeading(v) || SUSPICIOUS_ARTIFACT_RE.test(v.trim()));
}

export function repairHeadingForms(input: {
	bsModern: string;
	bsTraditional: string;
	variantsModern?: string[];
	variantsTraditional?: string[];
}) {
	let vMod = cleanVariants(input.variantsModern);
	let vTrad = cleanVariants(input.variantsTraditional);
	let bsModern = input.bsModern.trim();
	let bsTraditional = input.bsTraditional.trim();

	if (isHeading(bsModern)) {
		bsModern = vMod[0] ?? '';
		vMod = vMod.slice(1);
	}
	if (isHeading(bsTraditional)) {
		bsTraditional = vTrad[0] ?? '';
		vTrad = vTrad.slice(1);
	}

	return {
		bsModern,
		bsTraditional,
		variantsModern: vMod.filter((v) => v !== bsModern),
		variantsTraditional: vTrad.filter((v) => v !== bsTraditional)
	};
}

