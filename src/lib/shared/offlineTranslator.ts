import {
	alemannicSimilarity,
	expandAlemannicTokens,
	normalizeAlemannicPhonetic,
	normalizeAlemannicToken,
	normalizeLookupText
} from './alemannicPhonetics.ts';
import { analyzeBaselLinguistics, convertBaselStyle } from './baselLinguistics.ts';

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

function escapeRegExp(str: string): string {
	return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function preserveCase(source: string, target: string): string {
	if (!source || !target) return target;
	if (source === source.toUpperCase() && source.length > 1) return target.toUpperCase();
	const first = source[0];
	if (first === first.toUpperCase() && first !== first.toLowerCase()) {
		return target[0].toUpperCase() + target.slice(1);
	}
	return target[0].toLowerCase() + target.slice(1);
}

/**
 * Dialect-aware client/in-memory entry retrieval using normalized text,
 * Alemannic phonetic keys, contraction expansion, and character trigrams.
 */
export function rankEntriesForQuery<T extends GlossaryLikeEntry>(
	text: string,
	pool: T[],
	options: { maxGlossary?: number; maxPhrases?: number } = {}
): {
	exact: T | null;
	matchedGlossary: T[];
	relatedPhrases: T[];
} {
	const maxGlossary = options.maxGlossary ?? 10;
	const maxPhrases = options.maxPhrases ?? 5;
	const norm = normalizeLookupText(text);
	const phonQuery = normalizeAlemannicPhonetic(norm);
	const isSingleWordQuery = !norm.includes(' ') && norm.length >= 2;

	const tokens = expandAlemannicTokens(norm);
	const tokenSet = new Set(tokens);
	const contentTokens = tokens.filter((t) => t.length >= 3);
	const contentPhonSet = new Set(
		contentTokens.map(normalizeAlemannicToken).filter((p) => p.length >= 3)
	);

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

		// 1. Exact normalized match (or high-confidence single-word phonetic variant match)
		for (const c of candidates) {
			const cn = normalizeLookupText(c);
			if (!cn) continue;
			if (cn === norm) {
				const score = 100 + qualityBoost;
				if (score > exactScore) {
					exact = entry;
					exactScore = score;
				}
				break;
			}
			if (
				isSingleWordQuery &&
				!cn.includes(' ') &&
				norm.length >= 4 &&
				cn.length >= 4 &&
				phonQuery.length >= 4
			) {
				const cp = normalizeAlemannicPhonetic(cn);
				if (cp === phonQuery) {
					const score = 80 + qualityBoost;
					if (score > exactScore) {
						exact = entry;
						exactScore = score;
					}
				}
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
						const verbStem = cn.endsWith('en')
							? cn.slice(0, -2)
							: cn.endsWith('e')
								? cn.slice(0, -1)
								: null;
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

const OFFLINE_DE_TO_BS_MODERN: Array<[string, string]> = [
	['Guten Morgen', 'Guete Morge'],
	['Guten Abend', 'Guete Obe'],
	['Auf Wiedersehen', 'Ade'],
	['Vielen Dank', 'Merci vilmol'],
	['Entschuldigung', 'Äxgüsi'],
	['Baseldeutsch', 'Baseldütsch'],
	['wir haben', 'mir hän'],
	['wir sind', 'mir sinn'],
	['wir gehen', 'mir gön'],
	['wir müssen', 'mir müen'],
	['wir können', 'mir chönne'],
	['ich bin', 'ich bi'],
	['ich habe', 'ich ha'],
	['ich gehe', 'ich gang'],
	['ich spreche', 'ich red'],
	['kommst du', 'chunsch'],
	['hast du', 'hesch'],
	['bist du', 'bisch'],
	['danke', 'merci'],
	['hallo', 'sali'],
	['heute', 'hüt'],
	['morgen', 'morn'],
	['gestern', 'geschter'],
	['nicht', 'nid'],
	['nichts', 'nüt'],
	['keinen', 'kei'],
	['keine', 'kei'],
	['kein', 'kei'],
	['etwas', 'öppis'],
	['jemand', 'öpper'],
	['niemand', 'niemer'],
	['ist', 'isch'],
	['sind', 'sinn'],
	['hat', 'het'],
	['hast', 'hesch'],
	['geht', 'goht'],
	['gehen', 'goh'],
	['gegangen', 'gange'],
	['kommen', 'cho'],
	['kommt', 'chunnt'],
	['haben', 'hän'],
	['gegeben', 'gäh'],
	['kann', 'cha'],
	['Riehen', 'Rieche'],
	['Stück', 'Stuck'],
	['Fahrrad', 'Velo'],
	['Butter', 'Anke'],
	['Kartoffeln', 'Härdöpfel'],
	['einkaufen', 'poschte'],
	['arbeiten', 'schaffe'],
	['schauen', 'luege'],
	['weinen', 'briegge'],
	['wir', 'mir']
];

const OFFLINE_BS_TO_DE_BASE: Array<[string, string]> = [
	['danggscheen vyylmol', 'vielen Dank'],
	['merci vilmol', 'vielen Dank'],
	['danggscheen', 'danke'],
	['baseldytsch', 'Baseldeutsch'],
	['baseldütsch', 'Baseldeutsch'],
	['häärdepfel', 'Kartoffeln'],
	['härdöpfel', 'Kartoffeln'],
	['baaräbli', 'Regenschirm'],
	['hanis', 'habe ich es'],
	['hani', 'habe ich'],
	['heschs', 'hast du es'],
	['hets', 'hat es'],
	['bini', 'bin ich'],
	['ischs', 'ist es'],
	['gits', 'gibt es'],
	['chani', 'kann ich'],
	['kani', 'kann ich'],
	['muessi', 'muss ich'],
	['woni', 'als ich'],
	['ases', 'dass es'],
	['sott', 'sollte'],
	['sött', 'sollte'],
	['sett', 'sollte'],
	['längt', 'reicht'],
	['poschte', 'einkaufen'],
	['schaffe', 'arbeiten'],
	['briegge', 'weinen'],
	['luege', 'schauen'],
	['dringge', 'trinken'],
	['veelo', 'Fahrrad'],
	['velo', 'Fahrrad'],
	['dram', 'Strassenbahn'],
	['angge', 'Butter'],
	['anke', 'Butter'],
	['kuchi', 'Küche'],
	['chuchi', 'Küche'],
	['kääs', 'Käse'],
	['chääs', 'Käse'],
	['hyt', 'heute'],
	['hüt', 'heute'],
	['morn', 'morgen'],
	['geschter', 'gestern'],
	['nit', 'nicht'],
	['nid', 'nicht'],
	['nyt', 'nichts'],
	['nüt', 'nichts'],
	['kai', 'kein'],
	['kei', 'kein'],
	['eppis', 'etwas'],
	['öppis', 'etwas'],
	['isch', 'ist'],
	['sinn', 'sind'],
	['hän', 'haben'],
	['hesch', 'hast'],
	['het', 'hat'],
	['goot', 'geht'],
	['goht', 'geht'],
	['ych', 'ich'],
	['myr', 'wir'],
	['mir', 'wir']
];

/**
 * Lightweight client-side offline translator using phonetic/fuzzy cached glossary matching,
 * deterministic Modern <-> Traditional style conversion, and factual linguistic notes.
 */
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
	matchedGlossary: T[];
} {
	const trimmed = text.trim();
	const { exact, matchedGlossary } = rankEntriesForQuery(trimmed, cachedEntries, {
		maxGlossary: 10,
		maxPhrases: 4
	});

	if (exact) {
		const translation =
			direction === 'bs-to-de'
				? exact.de
				: style === 'traditional'
					? exact.bsTraditional
					: exact.bsModern;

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
				direction === 'de-to-bs'
					? style === 'traditional'
						? exact.bsModern
						: exact.bsTraditional
					: undefined,
			variants: {
				modern: getUniqueVariants(exact.bsModern, exact.variantsModern),
				traditional: getUniqueVariants(exact.bsTraditional, exact.variantsTraditional)
			},
			grammarNotes: exact.notes || analysis.grammarNote,
			source: 'offline-exact',
			matchedEntryId: exact.id,
			matchedGlossary
		};
	}

	// 2. Glossary + rule substitution
	if (direction === 'bs-to-de') {
		let out = trimmed;
		const pairs: Array<[string, string]> = [];
		for (const e of matchedGlossary) {
			for (const f of [e.bsModern, e.bsTraditional, ...e.variantsModern, ...e.variantsTraditional]) {
				if (f && f.length >= 2) pairs.push([f, e.de]);
			}
		}
		pairs.push(...OFFLINE_BS_TO_DE_BASE);
		pairs.sort((a, b) => b[0].length - a[0].length);
		const seen = new Set<string>();
		for (const [src, dst] of pairs) {
			const key = src.toLowerCase();
			if (seen.has(key)) continue;
			seen.add(key);
			const re = new RegExp(`(?<![\\p{L}])${escapeRegExp(src)}(?![\\p{L}])`, 'giu');
			out = out.replace(re, (m) => preserveCase(m, dst));
		}
		const analysis = analyzeBaselLinguistics({
			sourceText: trimmed,
			targetText: out,
			direction,
			style,
			matchedGlossary
		});
		return {
			translation: out,
			variants: { modern: [], traditional: [] },
			grammarNotes: analysis.grammarNote
				? `${analysis.grammarNote} (Offline-Wörterbuch)`
				: 'Offline übersetzt aus dem gespeicherten Wörterbuch.',
			source: 'offline-glossary',
			matchedGlossary
		};
	}

	// DE -> BS: build Modern base from matched glossary + core pairs, then derive Traditional deterministically
	const applyDeToBsModern = () => {
		let out = trimmed.replace(/ß/g, 'ss');
		const pairs: Array<[string, string]> = [
			...matchedGlossary.map((e): [string, string] => [e.de, e.bsModern]),
			...OFFLINE_DE_TO_BS_MODERN
		];
		pairs.sort((a, b) => b[0].length - a[0].length);
		const seen = new Set<string>();
		for (const [src, dst] of pairs) {
			const key = src.toLowerCase();
			if (seen.has(key)) continue;
			seen.add(key);
			const re = new RegExp(`(?<![\\p{L}])${escapeRegExp(src)}(?![\\p{L}])`, 'giu');
			out = out.replace(re, (m) => preserveCase(m, dst));
		}
		return out;
	};

	const modern = applyDeToBsModern();
	const traditional = convertBaselStyle(modern, 'traditional', matchedGlossary);
	const translation = style === 'traditional' ? traditional : modern;
	const otherStyleTranslation = style === 'traditional' ? modern : traditional;

	const analysis = analyzeBaselLinguistics({
		sourceText: trimmed,
		targetText: translation,
		direction,
		style,
		matchedGlossary
	});

	return {
		translation,
		otherStyleTranslation,
		variants: { modern: [], traditional: [] },
		grammarNotes: analysis.grammarNote
			? `${analysis.grammarNote} (Offline-Wörterbuch)`
			: 'Offline übersetzt aus dem gespeicherten Wörterbuch.',
		source: 'offline-glossary',
		matchedGlossary
	};
}
