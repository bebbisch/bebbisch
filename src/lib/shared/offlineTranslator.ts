import { ruleBasedFallback } from './rules.ts';
import { exactStyle, primary, reviewOf, sourceForms, type Reviews } from './lexicon.ts';
import {
	alemannicSimilarity,
	expandAlemannicTokens,
	normalizeAlemannicPhonetic,
	normalizeAlemannicToken,
	normalizeLookupText
} from './alemannicPhonetics.ts';
import { analyzeBaselLinguistics } from './baselLinguistics.ts';

export interface GlossaryLikeEntry {
	id: number;
	entryType: string;
	de: string;
	bsModern: string;
	bsTraditional: string;
	variantsModern: string[];
	variantsTraditional: string[];
	grammarTags: string[];
	notes: string;
	sourceName: string;
	sourceUrl: string;
	sourceLicense: string;
	upvotes: number;
	downvotes: number;
	status: string;
	reviews?: Reviews;
	matchedForm?: string;
}

export type TranslationDirection = 'de-to-bs' | 'bs-to-de';
export type DialectStyle = 'modern' | 'traditional';

/**
 * Returns unique, clean variant strings excluding exact (case-insensitive) duplicates of the primary form.
 */
export function getUniqueVariants(primary: string, variants?: string[] | null): string[] {
	if (!variants || variants.length === 0) return [];
	const seen = new Set<string>([primary.trim().toLowerCase()]);
	const clean: string[] = [];
	for (const raw of variants) {
		const v = raw?.trim();
		if (!v) continue;
		const key = v.toLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		clean.push(v);
	}
	return clean;
}

export function rankEntriesForQuery<T extends GlossaryLikeEntry>(
	text: string,
	pool: T[],
	options: {
		maxGlossary?: number;
		maxPhrases?: number;
		direction?: TranslationDirection;
		style?: DialectStyle;
		tokens?: string[];
	} = {}
): {
	exact: T | null;
	matchedGlossary: T[];
	relatedPhrases: T[];
} {
	const maxGlossary = options.maxGlossary ?? 10;
	const maxPhrases = options.maxPhrases ?? 5;
	const norm = normalizeLookupText(text);

	const tokens = options.tokens ?? expandAlemannicTokens(norm);
	const tokenSet = new Set(tokens);
	const contentTokens = tokens.filter((t) => t.length >= 3);
	const contentPhonSet = new Set(contentTokens.map(normalizeAlemannicToken).filter((p) => p.length >= 3));

	let exact: T | null = null;
	let exactScore = -1;
	const scoredWords: Array<{ entry: T; score: number }> = [];
	const scoredPhrases: Array<{ entry: T; score: number }> = [];

	for (const entry of pool) {
		const candidates = [
			entry.de,
			entry.bsModern,
			entry.bsTraditional,
			...(entry.variantsModern ?? []),
			...(entry.variantsTraditional ?? [])
		].filter(Boolean);

		const qualityBoost = (entry.status === 'verified' ? 2 : 0) + Math.min(entry.upvotes, 10) * 0.1;

		const src = options.direction ? sourceForms(entry, options.direction) : candidates;
		const hasTarget = options.direction !== 'de-to-bs' || primary(entry, options.style ?? 'modern');
		const matched = src.find((c) => normalizeLookupText(c) === norm);
		if (norm && matched && hasTarget) {
			const direction = options.direction ?? 'de-to-bs';
			const selected = exactStyle(entry, text, direction, options.style ?? 'modern');
			const review = reviewOf(entry, selected, direction === 'de-to-bs' ? primary(entry, selected) : matched);
			const score = (review === 'editorial' ? 20 : review === 'community' ? 10 : 0) + qualityBoost;
			if (score > exactScore || (score === exactScore && exact && entry.id < exact.id)) {
				exact = entry;
				exactScore = score;
			}
		}

		// 2. Glossary word / idiom scoring (exact token, phonetic variant, inflection, fuzzy trigram)
		if (entry.entryType === 'word' || entry.entryType === 'idiom') {
			let score = 0;
			for (const c of candidates) {
				const cn = normalizeLookupText(c);
				if (!cn) continue;
				if (tokenSet.has(cn)) {
					score = Math.max(score, 10 + qualityBoost);
				} else if (cn.includes(' ') && cn.length >= 5 && norm.includes(cn)) {
					score = Math.max(score, 8.5 + qualityBoost);
				} else if (!cn.includes(' ') && cn.length >= 4) {
					const cp = normalizeAlemannicToken(cn);
					if (cp.length >= 4 && contentPhonSet.has(cp)) {
						score = Math.max(score, 7.5 + qualityBoost);
					} else {
						const verbStem = cn.endsWith('en') ? cn.slice(0, -2) : cn.endsWith('e') ? cn.slice(0, -1) : null;
						for (const tok of contentTokens) {
							const isInflection =
								tok === `${cn}n` ||
								tok === `${cn}e` ||
								tok === `${cn}en` ||
								tok === `${cn}s` ||
								tok === `${cn}er` ||
								(verbStem !== null &&
									verbStem.length >= 3 &&
									(tok === verbStem ||
										tok === `${verbStem}e` ||
										tok === `${verbStem}t` ||
										tok === `${verbStem}sch` ||
										tok === `${verbStem}st` ||
										tok === `${verbStem}en`));
							if (isInflection) {
								score = Math.max(score, 6 + qualityBoost);
								break;
							}
							if (tok.length >= 5 && cn.length >= 5) {
								const sim = alemannicSimilarity(tok, cn);
								if (sim >= 0.72) {
									score = Math.max(score, 5.5 * sim + qualityBoost);
								}
							}
						}
					}
				}
			}
			if (score > 0) {
				scoredWords.push({ entry, score });
			}
		} else {
			// 3. Phrase relevance scoring (token + phonetic overlap + trigram phrase similarity)
			const entryRawTokens = new Set(
				candidates
					.map(normalizeLookupText)
					.join(' ')
					.split(' ')
					.filter((t) => t.length >= 3)
			);
			const entryPhonTokens = new Set(
				Array.from(entryRawTokens)
					.map(normalizeAlemannicToken)
					.filter((p) => p.length >= 3)
			);

			let overlap = 0;
			for (const t of contentTokens) {
				if (entryRawTokens.has(t)) {
					overlap += 1;
				} else {
					const tp = normalizeAlemannicToken(t);
					if (tp.length >= 4 && entryPhonTokens.has(tp)) {
						overlap += 0.75;
					}
				}
			}

			let phraseSim = 0;
			if (norm.length >= 6) {
				for (const c of candidates) {
					phraseSim = Math.max(phraseSim, alemannicSimilarity(norm, c));
				}
			}

			if (overlap > 0 || phraseSim >= 0.35) {
				scoredPhrases.push({
					entry,
					score: overlap * 4 + phraseSim * 8 + qualityBoost
				});
			}
		}
	}

	scoredWords.sort((a, b) => b.score - a.score);
	scoredPhrases.sort((a, b) => b.score - a.score);

	const matchedGlossary = scoredWords
		.filter((s) => !exact || s.entry.id !== exact.id)
		.slice(0, maxGlossary)
		.map((s) => s.entry);

	let relatedPhrases = scoredPhrases
		.filter((s) => !exact || s.entry.id !== exact.id)
		.slice(0, maxPhrases)
		.map((s) => s.entry);

	if (relatedPhrases.length === 0) {
		relatedPhrases = pool
			.filter((e) => e.entryType === 'phrase' && (!exact || e.id !== exact.id))
			.sort((a, b) => b.upvotes - b.downvotes - (a.upvotes - a.downvotes))
			.slice(0, maxPhrases);
	}

	return { exact, matchedGlossary, relatedPhrases };
}

export function translateOffline<T extends GlossaryLikeEntry>(
	text: string,
	direction: TranslationDirection,
	style: DialectStyle,
	cachedEntries: T[]
): {
	translation: string;
	otherStyleTranslation?: string;
	variants: { modern: string[]; traditional: string[] };
	grammarNotes: string;
	source: 'offline-exact' | 'offline-glossary';
	matchedEntryId?: number;
	matchedEntry?: T;
	qualityStatus?: 'verified' | 'unverified';
	suggestion?: string;
	matchedGlossary: T[];
} {
	const trimmed = text.trim();
	const { exact, matchedGlossary } = rankEntriesForQuery(trimmed, cachedEntries, {
		maxGlossary: 10,
		maxPhrases: 4,
		direction,
		style
	});

	if (exact) {
		const translation =
			direction === 'bs-to-de' ? exact.de : style === 'traditional' ? exact.bsTraditional : exact.bsModern;

		const analysis = analyzeBaselLinguistics({
			sourceText: trimmed,
			targetText: translation,
			direction,
			style,
			matchedGlossary: [exact, ...matchedGlossary]
		});

		return {
			translation,
			otherStyleTranslation:
				direction === 'de-to-bs' ? (style === 'traditional' ? exact.bsModern : exact.bsTraditional) : undefined,
			variants: {
				modern: getUniqueVariants(exact.bsModern, exact.variantsModern),
				traditional: getUniqueVariants(exact.bsTraditional, exact.variantsTraditional)
			},
			grammarNotes: exact.notes || analysis.grammarNote,
			source: 'offline-exact',
			matchedEntryId: exact.id,
			matchedEntry: exact,
			qualityStatus:
				reviewOf(
					exact,
					exactStyle(exact, trimmed, direction, style),
					direction === 'de-to-bs'
						? translation
						: (sourceForms(exact, direction).find(
								(v) => normalizeLookupText(v) === normalizeLookupText(trimmed)
							) ?? '')
				) === 'open'
					? 'unverified'
					: 'verified',
			matchedGlossary
		};
	}

	const similar = matchedGlossary
		.flatMap((e) => sourceForms(e, direction))
		.find((v) => v.length >= 4 && normalizeAlemannicPhonetic(v) === normalizeAlemannicPhonetic(trimmed));
	return {
		...ruleBasedFallback(trimmed, direction, style, matchedGlossary),
		variants: { modern: [], traditional: [] },
		source: 'offline-glossary',
		suggestion: similar,
		matchedGlossary
	};
}
