import type { DialectStyle } from './dialectCheck.ts';
import { normalizeLookupText } from './alemannicPhonetics.ts';

export type LinguisticsDirection = 'de-to-bs' | 'bs-to-de';

export interface GlossaryStyleHint {
	de: string;
	bsModern: string;
	bsTraditional: string;
	notes?: string;
	grammarTags?: string[];
}

export interface LinguisticFeature {
	tag:
		| 'entrundung'
		| 'k-anlaut'
		| 'lenisierung'
		| 'morphologie'
		| 'klisis'
		| 'lexik';
	label: string;
	examples: string[];
}

export interface BaselLinguisticAnalysis {
	tags: string[];
	features: LinguisticFeature[];
	grammarNote: string;
}

function escapeRegExp(str: string): string {
	return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function preserveCase(source: string, target: string): string {
	if (!source || !target) return target;
	if (source === source.toUpperCase() && source.length > 1) {
		return target.toUpperCase();
	}
	const first = source[0];
	if (first === first.toUpperCase() && first !== first.toLowerCase()) {
		return target[0].toUpperCase() + target.slice(1);
	}
	return target[0].toLowerCase() + target.slice(1);
}

/**
 * Curated bidirectional pairs between Modern Baseldütsch and Traditional Baseldytsch.
 * Format: [modern, traditional, reversible?]
 * Multi-word phrases come first when sorted by length at runtime.
 */
const STYLE_PAIRS: Array<[string, string, boolean]> = [
	// Multi-word greetings, phrases & pronouns+verbs
	['Merci vilmol', 'Danggscheen vyylmol', true],
	['Guete Obe', 'Guete Oobe', true],
	['mir gön', 'myr geen', true],
	['ihr gön', 'ihr geen', true],
	['si gön', 'si geen', true],
	['mir müen', 'myr mien', true],
	['ihr müen', 'ihr mien', true],
	['si müen', 'si mien', true],
	['mir chönne', 'myr kenne', true],
	['ihr chönne', 'ihr kenne', true],
	['si chönne', 'si kenne', true],
	['mir hän', 'myr hän', true],
	['mir sinn', 'myr sinn', true],
	['mir stöhn', 'myr steen', true],
	['mir tüen', 'myr dien', true],
	['bi euch', 'byy aich', true],
	['fürs erschte', 'fyrs eerschte', true],
	['ich bi', 'ych bi', true],
	['ich ha', 'ych ha', true],
	['ich gang', 'ych gang', true],
	['ich red', 'ych reed', true],
	['ich weiss', 'ych waiss', true],

	// Core pronouns, negation & function words
	['ich', 'ych', true],
	['mir', 'myr', true],
	['nid', 'nit', true],
	['nüt', 'nyt', true],
	['kei', 'kai', true],
	['keis', 'kais', true],
	['keini', 'kaini', true],
	['keine', 'kaini', false],
	['für', 'fyr', true],
	['über', 'yyber', true],
	['öppis', 'eppis', true],
	['öbbis', 'eppis', false],
	['öpper', 'epper', true],
	['hüt', 'hyt', true],
	['vil', 'vyyl', true],
	['wil', 'wyyl', true],
	['wieso', 'worumm', true],
	['uf', 'uff', true],
	['bi', 'byy', true],
	['sii', 'syy', true],
	['gsii', 'gsyy', true],
	['mit em', 'mit em', false],

	// Basel verbs & auxiliaries
	['goh', 'goo', true],
	['goht', 'goot', true],
	['gohsch', 'goosch', true],
	['gön', 'geen', true],
	['stoh', 'stoo', true],
	['stoht', 'stoot', true],
	['stohsch', 'stoosch', true],
	['stöhn', 'steen', true],
	['müen', 'mien', true],
	['tüen', 'dien', true],
	['cha', 'kaa', true],
	['chasch', 'kasch', true],
	['chönne', 'kenne', false], // avoid reverse-converting standard «kenne» (kennen)
	['chönnt', 'kennt', false],
	['chönnti', 'kennt', false],
	['cho', 'koo', true],
	['zruggcho', 'zruggkoo', true],
	['mitcho', 'mitkoo', true],
	['becho', 'bekoo', true],
	['verbicho', 'verbyykoo', true],
	['heimcho', 'haimkoo', true],
	['chunsch', 'kunnsch', true],
	['chunnt', 'kunnt', true],
	['chumm', 'kumm', true],
	['chömme', 'kemme', true],
	['gäh', 'gää', true],
	['sage', 'saage', true],
	['trinke', 'dringge', true],
	['chaufe', 'kaufe', true],
	['chauft', 'kauft', true],
	['gchauft', 'kauft', true],
	['chaufsch', 'kaufsch', true],
	['choche', 'koche', true],
	['chocht', 'kocht', true],
	['fahre', 'faare', true],
	['schlofe', 'schloofe', true],
	['froge', 'frooge', true],
	['zügle', 'zyygle', true],
	['igstellt', 'yygstellt', true],
	['ygstellt', 'yygstellt', false],

	// k-Anlaut, Entrundung, Lenisierung & Basel shibboleths
	['Baseldütsch', 'Baseldytsch', true],
	['Chleibasel', 'Glaibasel', true],
	['Merci', 'Danggscheen', true],
	['Ade', 'Adee', true],
	['Äxgüsi', 'Exgysee', true],
	['Chind', 'Kind', true],
	['Chinder', 'Kinder', true],
	['Chindli', 'Kindli', true],
	['Chueche', 'Kueche', true],
	['Chüechli', 'Kiechli', true],
	['Chuchi', 'Kuchi', true],
	['Chääs', 'Kääs', true],
	['Chopf', 'Kopf', true],
	['Chäller', 'Käller', true],
	['chalt', 'kalt', true],
	['chalti', 'kalti', true],
	['chalte', 'kalte', true],
	['chlai', 'glai', true],
	['chli', 'glai', false],
	['Anke', 'Angge', true],
	['Härdöpfel', 'Häärdepfel', true],
	['Velo', 'Veelo', true],
	['Stuck', 'Stigg', true],
	['Stugg', 'Stigg', false],
	['Obe', 'Oobe', true],
	['Name', 'Naame', true],
	['Johr', 'Joor', true],
	['Zyt', 'Zytt', true],
	['Nomidaag', 'Noomidaag', true],
	['Zmittag', 'Zmiddaag', true],
	['grüen', 'grien', true],
	['müed', 'mied', true],
	['Gmües', 'Gmies', true],
	['früener', 'friener', true],
	['Hüüser', 'Hyyser', true],
	['Lüt', 'Lyt', true],
	['tüür', 'dyyr', true],
	['spot', 'spoot', true],
	['schön', 'scheen', true],
	['schöni', 'scheeni', true],
	['grösser', 'greesser', true],
	['Öpfel', 'Epfel', true],
	['Schlüssel', 'Schlissel', true],
	['Tisch', 'Disch', true],
	['Tür', 'Dyyr', true],
	['Täller', 'Däller', true],
	['Tram', 'Dram', true],
	['Himmelstierli', 'Jeesusdierli', true],
	['Santihanstrübeli', 'Santihanstryybel', true],
	['güsel', 'Ghyyder', false],
	['ghüder', 'Ghyyder', true]
];

/**
 * Deterministically converts a Basel German text between Modern Baseldütsch
 * and Traditional Baseldytsch using matched glossary pairs + Basel phonology rules.
 */
export function convertBaselStyle(
	text: string,
	targetStyle: DialectStyle,
	glossary: GlossaryStyleHint[] = []
): string {
	const input = text.trim();
	if (!input) return '';

	const pairs: Array<[string, string]> = [];
	const seenSource = new Set<string>();

	const addPair = (src: string, dst: string) => {
		const s = src.trim();
		const d = dst.trim();
		if (!s || !d || s.toLowerCase() === d.toLowerCase()) return;
		const key = s.toLowerCase();
		if (seenSource.has(key)) return;
		seenSource.add(key);
		pairs.push([s, d]);
	};

	// 1. Glossary-specific pairs first (highest domain precision)
	const sortedGlossary = [...glossary].sort((a, b) => {
		const lenA = (targetStyle === 'traditional' ? a.bsModern : a.bsTraditional).length;
		const lenB = (targetStyle === 'traditional' ? b.bsModern : b.bsTraditional).length;
		return lenB - lenA;
	});
	for (const g of sortedGlossary) {
		if (targetStyle === 'traditional') {
			addPair(g.bsModern, g.bsTraditional);
		} else {
			addPair(g.bsTraditional, g.bsModern);
		}
	}

	// 2. Curated Basel phonological & morphological style pairs
	for (const [modern, trad, reversible] of STYLE_PAIRS) {
		if (targetStyle === 'traditional') {
			addPair(modern, trad);
		} else if (reversible) {
			addPair(trad, modern);
		}
	}

	// Longest matches first so multi-word phrases win over single tokens
	pairs.sort((a, b) => b[0].length - a[0].length);

	// Use placeholder tokens so earlier replacements are not re-transformed by later rules
	const replacements: string[] = [];
	let out = input.replace(/ß/g, 'ss');

	for (const [src, dst] of pairs) {
		const re = new RegExp(`(?<![\\p{L}])${escapeRegExp(src)}(?![\\p{L}])`, 'giu');
		out = out.replace(re, (match) => {
			const idx = replacements.length;
			replacements.push(preserveCase(match, dst));
			return `\u0002${idx}\u0003`;
		});
	}

	// 3. Gentle Entrundung for remaining unreplaced umlauts when targeting Traditional Baseldytsch
	if (targetStyle === 'traditional') {
		const protectedProperNouns = new Set(['zürich', 'österreich', 'köln', 'münchen', 'genf']);
		out = out.replace(/\u0002\d+\u0003|[\p{L}]+/gu, (token) => {
			if (token.startsWith('\u0002') || protectedProperNouns.has(token.toLowerCase())) return token;
			return token
				.replace(/üe/g, 'ie')
				.replace(/Üe/g, 'Ie')
				.replace(/äu/g, 'ai')
				.replace(/Äu/g, 'Ai')
				.replace(/ü/g, 'y')
				.replace(/Ü/g, 'Y')
				.replace(/ö/g, 'e')
				.replace(/Ö/g, 'E');
		});
	}

	// Restore placeholders
	out = out.replace(/\u0002(\d+)\u0003/g, (_, idx) => replacements[Number(idx)] ?? '');

	return out;
}

const KLISIS_PATTERNS: Array<{ pattern: RegExp; gloss: string }> = [
	{ pattern: /(?<![\p{L}])hanis(?![\p{L}])/iu, gloss: 'hanis = habe ich es' },
	{ pattern: /(?<![\p{L}])hani(?![\p{L}])/iu, gloss: 'hani = habe ich' },
	{ pattern: /(?<![\p{L}])heschs(?![\p{L}])/iu, gloss: 'heschs = hast du es' },
	{ pattern: /(?<![\p{L}])hets(?![\p{L}])/iu, gloss: 'hets = hat es' },
	{ pattern: /(?<![\p{L}])häns(?![\p{L}])/iu, gloss: 'häns = haben sie/wir es' },
	{ pattern: /(?<![\p{L}])bini(?![\p{L}])/iu, gloss: 'bini = bin ich' },
	{ pattern: /(?<![\p{L}])ischs(?![\p{L}])/iu, gloss: 'ischs = ist es' },
	{ pattern: /(?<![\p{L}])gits(?![\p{L}])/iu, gloss: 'gits = gibt es' },
	{ pattern: /(?<![\p{L}])(?:chani|kani)(?![\p{L}])/iu, gloss: 'chani/kani = kann ich' },
	{ pattern: /(?<![\p{L}])muessi(?![\p{L}])/iu, gloss: 'muessi = muss ich' },
	{ pattern: /(?<![\p{L}])wotti(?![\p{L}])/iu, gloss: 'wotti = will ich' },
	{ pattern: /(?<![\p{L}])woni(?![\p{L}])/iu, gloss: 'woni = als/wo ich' },
	{ pattern: /(?<![\p{L}])(?:ases|dasses)(?![\p{L}])/iu, gloss: 'ases = dass es' }
];

const ENTRUNDUNG_RE =
	/(?<![\p{L}])(Baseldytsch|hyt|fyr|Hyyser|Lyt|Schlissel|Stigg|scheen(?:i|e)?|greesser|Epfel|eppis|epper|grien(?:i|e)?|friener|mied|Gmies|Brieder|fraie|draime|kai(?:s|ni)?|nyt|glai(?:ni|ne)?|dyyr|zyygle|yyber|yygstellt|Ghyyder|Kiechli|Santihanstryybel|byy|syy|gsyy|myr|ych|Zytt|vyyl|wyyl)(?![\p{L}])/giu;

const K_ANLAUT_RE =
	/(?<![\p{L}])(Kind(?:er|li)?|koo|zruggkoo|mitkoo|bekoo|kunnsch|kunnt|kumm|kemme|kaa|kasch|Kuchi|Kääs|Kueche|Kopf|Käller|kalt(?:i|e)?|kaufe|kauft|kaufsch|koche|kocht)(?![\p{L}])/giu;

const LENISIERUNG_RE =
	/(?<![\p{L}])(Daag|Disch|Däller|Dyyr|Dram|Brugg|Angge|dringge|Danggscheen|Blaggedde|glai|Glaibasel|Noomidaag|Zmiddaag|bass uff)(?![\p{L}])/giu;

const MORPHOLOGIE_RE =
	/(?<![\p{L}])(hän|sinn|geen|gön|mien|müen|goot|goht|stoot|stoht|nit|nid|gää|gäh|gsait|hesch|het|sott|sött|sett)(?![\p{L}])/giu;

function collectMatches(text: string, re: RegExp, max = 3): string[] {
	re.lastIndex = 0;
	const found: string[] = [];
	const seen = new Set<string>();
	let m: RegExpExecArray | null;
	while ((m = re.exec(text)) !== null) {
		const token = m[0];
		const key = token.toLowerCase();
		if (!seen.has(key)) {
			seen.add(key);
			found.push(token);
			if (found.length >= max) break;
		}
	}
	return found;
}

/**
 * Deterministic, hallucination-free linguistic analyzer for Basel German.
 * Inspects ONLY the actual source/target text and matched glossary terms
 * to extract verified linguistic tags and a factual 1-sentence grammar note.
 */
export function analyzeBaselLinguistics(params: {
	sourceText: string;
	targetText: string;
	direction: LinguisticsDirection;
	style: DialectStyle;
	matchedGlossary?: GlossaryStyleHint[];
}): BaselLinguisticAnalysis {
	const { sourceText, targetText, direction, style, matchedGlossary = [] } = params;
	const bsText = direction === 'de-to-bs' ? targetText : sourceText;
	const deText = direction === 'de-to-bs' ? sourceText : targetText;
	const bsNorm = normalizeLookupText(bsText);
	const deNorm = normalizeLookupText(deText);

	const features: LinguisticFeature[] = [];

	// 1. Klisis / spoken contractions (especially informative in BS -> DE)
	const klisisExamples: string[] = [];
	for (const k of KLISIS_PATTERNS) {
		const m = k.pattern.exec(bsText);
		if (m) {
			klisisExamples.push(`«${m[0]}» (${k.gloss.split(' = ')[1]})`);
			if (klisisExamples.length >= 2) break;
		}
	}
	if (klisisExamples.length > 0) {
		features.push({
			tag: 'klisis',
			label: 'Verschmelzung (Klisis)',
			examples: klisisExamples
		});
	}

	// 2. Entrundung (classic Basel feature)
	const entrundung = collectMatches(bsText, ENTRUNDUNG_RE, 3);
	if (entrundung.length > 0) {
		features.push({
			tag: 'entrundung',
			label: 'Basler Entrundung',
			examples: entrundung.map((w) => `«${w}»`)
		});
	}

	// 3. Niederalemannischer k-Anlaut (distinctive in traditional Baseldytsch)
	if (style === 'traditional' || direction === 'bs-to-de') {
		const kAnlaut = collectMatches(bsText, K_ANLAUT_RE, 3);
		if (kAnlaut.length > 0) {
			features.push({
				tag: 'k-anlaut',
				label: 'niederalemannischer k-Anlaut',
				examples: kAnlaut.map((w) => `«${w}»`)
			});
		}
	}

	// 4. Lenisierung
	const lenisierung = collectMatches(bsText, LENISIERUNG_RE, 3);
	if (lenisierung.length > 0) {
		features.push({
			tag: 'lenisierung',
			label: 'Basler Lenisierung',
			examples: lenisierung.map((w) => `«${w}»`)
		});
	}

	// 5. Basel morphology
	const morphologie = collectMatches(bsText, MORPHOLOGIE_RE, 3);
	if (morphologie.length > 0) {
		features.push({
			tag: 'morphologie',
			label: 'Basler Formenlehre',
			examples: morphologie.map((w) => `«${w}»`)
		});
	}

	// 6. Verified lexical items actually present in both texts from matched glossary
	const lexikExamples: string[] = [];
	const seenLex = new Set<string>();
	for (const g of matchedGlossary) {
		const deTerm = g.de?.trim();
		const bsTerm = (style === 'traditional' ? g.bsTraditional : g.bsModern)?.trim();
		if (!deTerm || !bsTerm) continue;
		const deKey = normalizeLookupText(deTerm);
		const bsKey = normalizeLookupText(bsTerm);
		if (!deKey || !bsKey || deKey === bsKey || seenLex.has(bsKey)) continue;

		const bsPresent = bsNorm.includes(bsKey) || (g.bsModern && bsNorm.includes(normalizeLookupText(g.bsModern)));
		const dePresent = deNorm.includes(deKey);
		if (bsPresent || (direction === 'bs-to-de' && dePresent)) {
			seenLex.add(bsKey);
			lexikExamples.push(`«${bsTerm}» = ${deTerm}`);
			if (lexikExamples.length >= 2) break;
		}
	}
	if (lexikExamples.length > 0) {
		features.push({
			tag: 'lexik',
			label: 'Basler Wortschatz',
			examples: lexikExamples
		});
	}

	const tags = features.map((f) => f.tag);

	// Compose a concise, factual 1-sentence German note citing only observed features
	let grammarNote = '';
	if (features.length > 0) {
		const top = features.slice(0, 3).map((f) => `${f.label} (${f.examples.join(', ')})`);
		if (direction === 'bs-to-de') {
			grammarNote = `Erkannte Basler Merkmale: ${top.join(' · ')}.`;
		} else {
			const prefix =
				style === 'traditional' ? 'Traditionelles Baseldytsch' : 'Modernes Baseldütsch';
			grammarNote = `${prefix}: ${top.join(' · ')}.`;
		}
	}

	return { tags, features, grammarNote };
}
