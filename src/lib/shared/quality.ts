import { profiles } from './profiles.ts';
import { checkBsToDeOutput, checkDialectOutput, swissAlternatives } from './dialectCheck.ts';
import { normalizeLookupText, normalizeAlemannicPhonetic } from './alemannicPhonetics.ts';
import { sameLiterals, type ModelInput } from './segments.ts';
import { exactStyle, forms, reviewOf, sourceForms, wordsInText } from './lexicon.ts';
import type { GlossaryLikeEntry } from './offlineTranslator.ts';

export function reviewedForm(entry: GlossaryLikeEntry, p: ModelInput, target: string) {
	const style = exactStyle(entry, p.text, p.direction, p.style);
	const value =
		p.direction === 'de-to-bs'
			? target
			: (sourceForms(entry, p.direction).find((v) => normalizeLookupText(v) === normalizeLookupText(p.text)) ??
				'');
	return { style, value, review: reviewOf(entry, style, value) };
}

// Source and target context must agree before replacing a known confusion.
function repair({ direction, text, style }: ModelInput, out: string) {
	if (direction === 'de-to-bs') {
		if (/\bTaschentuch und (?:einen? )?Regenschirm\b/i.test(text))
			out = out.replace(
				/\b(?:es? Schirm|e Sagg)(?= und e(?:n)? (?:Räge|Rääge)?schirm\b)/iu,
				style === 'modern' ? 'es Nastuech' : 'es Naaseduech'
			);
		if (/\bhell und ruhig\b/i.test(text)) out = out.replace(/\bruhig und ruhig\b/i, 'häll und ruhig');
		if (/\bausfällt\b/i.test(text) && !/\bauffällt\b/i.test(text))
			out = out.replace(/\buffallt\b/gi, 'uusfallt');
	} else {
		if (/\bvee?lo\b/i.test(text) && /\be blatte\b/i.test(text))
			out = out.replace(/\bein Blatt\b/i, 'einen Platten');
		if (/\bgu[eä]t hai[m]\b/i.test(text)) out = out.replace(/\bgut heute\b/i, 'gut nach Hause');
		if (/\bsantihans/iu.test(text) && /pfl[yiü]ck|pfl[yiü]gg/iu.test(text))
			out = out
				.replace(/pflügen(?= (?:wir )?Santihans)/iu, 'pflücken')
				.replace(/Santihans(?:tr[üyi]+b\p{L}+|beeri)/giu, 'Johannisbeeren');
		if (/\b(?:himmels|jeesus)[td]ierli\b/i.test(text))
			out = out.replace(/\b(?:himmels|jeesus)[td]ierli\b/gi, 'Marienkäfer');
		out = out.replace(/\bam (?=\d{1,2}:\d{2} Uhr)/g, 'um ');
	}
	return out;
}

const checks: [RegExp, RegExp, string][] = [
	[/\bTaschentuch\b/i, /(?:naselümpe|naaseduech|nastuech|täschlituech)/iu, 'Taschentuch'],
	[/\bRegenschirm/i, /schirm|ba+r[aä]bli/iu, 'Regenschirm'],
	[/\bhingefallen\b/i, /\b(?:[a-zäöü]*gfa+lle|(?:um|ane|abe|hi)?(?:gh|k)(?:ai|ei|y)t)\b/iu, 'hingefallen'],
	[/\bausfällt\b/i, /uusfa|usfa|fa+llt .*uus/i, 'ausfallen'],
	[/\bhell\b/i, /\bh[äe]+ll\b/i, 'hell'],
	[/\bbestätig/i, /best[äe]tig|bescht[äe]tig/i, 'bestätigen']
];
const reverse: [RegExp, RegExp, string][] = [
	[/\bhaa?im\b/i, /heim|nach Hause/i, 'haim'],
	[/\bh[ie]lf\b/i, /hilf|geholfen/i, 'Hilfe'],
	[/\bsantihans/iu, /johannisbeer/i, 'Johannisbeeren'],
	[/\buusfall/i, /ausf|fällt .*aus/i, 'ausfallen'],
	[/\bbescht[äe]tig/i, /bestätig/iu, 'bestätigen']
];
export function assess<T extends GlossaryLikeEntry>(
	p: ModelInput,
	raw: string,
	terms: T[],
	warnings: string[] = [],
	exact?: T
) {
	const { text, direction, style } = p;
	const de = direction === 'de-to-bs';
	const translation = exact ? raw : repair(p, raw);
	const matchedGlossary = wordsInText(text, direction, style, terms);
	const suggestion =
		exact || text.includes(' ')
			? undefined
			: terms
					.flatMap((e) => sourceForms(e, direction))
					.find(
						(v) =>
							v.length >= 4 &&
							normalizeLookupText(v) !== normalizeLookupText(text) &&
							normalizeAlemannicPhonetic(v) === normalizeAlemannicPhonetic(text)
					);
	const meaning: string[] = [],
		completeness = [...warnings];
	const styleHints: string[] = [];
	if (!sameLiterals(text, translation))
		completeness.push('Zahl, Kennung oder Link verändert. Bitte mit dem Original vergleichen.');
	if (!exact) {
		const check = de
			? checkDialectOutput(translation, style, text)
			: checkBsToDeOutput(translation, text, matchedGlossary, 'ch');
		styleHints.push(...check.violations.map((v) => v.hint));
		for (const [src, dst, concept] of de ? checks : reverse) {
			const term = matchedGlossary.find((e) => e.de.toLowerCase() === concept.toLowerCase());
			const allowed = profiles[concept.toLowerCase()]?.[style];
			const equivalents = [
				...(term && de && term.status === 'verified' ? forms(term, style) : []),
				...(allowed ? [allowed.preferred, ...allowed.accepted] : [])
			];
			const target = ' ' + normalizeLookupText(translation) + ' ';
			if (
				src.test(text) &&
				!dst.test(translation) &&
				!equivalents.some((v) => target.includes(' ' + normalizeLookupText(v) + ' '))
			)
				meaning.push('Bedeutung von «' + concept + '» prüfen.');
		}
		const neg =
			/\b(?:nicht|nichts|keine?[nmsr]?|nie|niemals|niemand|nid|nit|nüt|nyt|nöd|kai|kei|kaini|keini|niemert)\b/gi;
		if ((text.match(neg)?.length ?? 0) !== (translation.match(neg)?.length ?? 0))
			meaning.push('Verneinung im Vergleich zum Original prüfen.');
		if (de) {
			// «het gfalle» can mean 'liked'. It cannot form the perfect of falling with a second auxiliary.
			if (
				/\bhingefallen\b/i.test(text) &&
				/\b(?:het|h[äa]t|hend|h[äa]nd) gfa+lle (?:isch|sinn?)\b/iu.test(translation)
			)
				meaning.push('Bedeutung von «hingefallen» prüfen.');
			const wishes = text.match(/\bmöchte(?:st|n|t)?\b/giu)?.length ?? 0;
			if (wishes > (translation.match(/\b(?:m[öe]cht\p{L}*|g[äe]rn)\b/giu)?.length ?? 0))
				meaning.push('Wunsch oder Modalverb «möchten» möglicherweise ausgelassen.');
			if (/\bwenn\b/i.test(text) && !/\bw[äe]nn\b/iu.test(translation))
				meaning.push('Bedingung mit «wenn» prüfen.');
		}
		const repeated = /(?<!\p{L})(\p{L}{3,}(?: \p{L}{3,}){0,2}) (?:und )?\1(?!\p{L})/iu;
		if (repeated.test(translation) && !repeated.test(text))
			completeness.push('Mögliche Wiederholung oder Auslassung.');
		if (
			(text.length > 45 && translation.length < text.length * 0.55) ||
			(/\b(?:und|oder|weil|will|aber|aaber|obwohl)\s*$/i.test(translation) &&
				!/\b(?:und|oder|weil|will|aber|aaber|obwohl)$/i.test(text))
		)
			completeness.push('Möglicherweise unvollständiger Satz.');
	}
	const senses: Record<string, string> = {
		dyyr: 'Tür oder teuer',
		anke: 'Butter oder buttern',
		bank: 'Sitzbank oder Geldinstitut'
	};
	const sense = senses[normalizeLookupText(text)];
	if (typeof sense === 'string' && (sense === senses.bank || !de))
		meaning.push('Mehrere Bedeutungen möglich (' + sense + '). Bitte Satzkontext angeben.');
	const qualityWarnings = [...new Set([...completeness, ...meaning, ...styleHints])];
	const alternatives = de
		? []
		: Object.entries(swissAlternatives)
				.filter(([word]) => new RegExp('\\b' + word + '\\b', 'i').test(translation))
				.map(([k, v]) => k + ' → ' + v);
	const verified = exact && reviewedForm(exact, p, translation).review !== 'open';
	const qualityStatus = qualityWarnings.length
		? ('uncertain' as const)
		: verified
			? ('verified' as const)
			: ('unverified' as const);
	return {
		translation,
		matchedGlossary,
		suggestion,
		alternatives,
		qualityWarnings,
		qualityStatus,
		checks: { meaning, completeness, style: styleHints },
		corrected: raw !== translation
	};
}
