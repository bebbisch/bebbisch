import {
	checkBsToDeOutput,
	checkDialectOutput,
	type DialectStyle
} from './dialectCheck.ts';
import {
	alemannicSimilarity,
	normalizeAlemannicPhonetic,
	normalizeLookupText
} from './alemannicPhonetics.ts';
import { analyzeBaselLinguistics } from './baselLinguistics.ts';
import { checkForSensitiveData } from './pii.ts';
import { computeChrF } from './evalMetrics.ts';

export interface ParallelTriple {
	id: string;
	entryType: 'phrase' | 'word' | 'idiom';
	de: string;
	bsModern: string;
	bsTraditional: string;
	variantsModern?: string[];
	variantsTraditional?: string[];
	sourceName: string;
	sourceLicense: string;
	status: 'verified' | 'community' | 'synthetic';
	weight?: number;
	allowedTasks?: readonly string[];
}

export interface ValidationResult {
	ok: boolean;
	score: number; // 0..100 deterministic quality score (also usable as RLVR reward)
	reasons: string[];
	tags: string[];
}

export interface Seq2SeqSample {
	id: string;
	task: 'de2bs_modern' | 'de2bs_trad' | 'bs2de' | 'modern2trad' | 'trad2modern';
	input: string;
	target: string;
	weight: number;
	source: string;
	license: string;
}

export interface ChatSftSample {
	id: string;
	task: 'de2bs_modern' | 'de2bs_trad' | 'bs2de';
	messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
	weight: number;
	source: string;
	license: string;
}

export interface GrpoPromptSample {
	id: string;
	direction: 'de-to-bs' | 'bs-to-de';
	style: DialectStyle;
	sourceText: string;
	prompt: string;
	references: string[];
	source: string;
}

const WIKI_MARKUP_RE = /[{}|[\]=<>]/;
const ALLOWED_LICENSES = new Set([
	'cc by-sa 4.0',
	'cc-by-sa-4.0',
	'cc by 4.0',
	'cc-by-4.0',
	'cc by 2.0 fr',
	'cc0 1.0',
	'cc0',
	'public domain'
]);

/**
 * Checks whether a license string is compatible with Bebbisch.ch's open CC BY-SA 4.0 policy.
 * Explicitly rejects non-commercial (NC) or no-derivatives (ND) licenses.
 */
export function isOpenCompatibleLicense(license?: string): boolean {
	if (!license) return false;
	const norm = license.trim().toLowerCase();
	if (norm.includes('nc') || norm.includes('nd') || norm.includes('non-commercial')) {
		return false;
	}
	return ALLOWED_LICENSES.has(norm);
}

/**
 * Builds a strict leakage-prevention lookup set (exact normalized + Alemannic phonetic keys)
 * from held-out evaluation records so eval sentences can never leak into training splits.
 */
export function buildHoldoutKeySet(
	evalRecords: Array<{
		de?: string;
		bs?: string;
		bs_modern?: string;
		bs_traditional?: string;
		variants?: { de?: string[]; bs_modern?: string[]; bs_traditional?: string[] };
	}>
): { exactKeys: Set<string>; phoneticKeys: Set<string> } {
	const exactKeys = new Set<string>();
	const phoneticKeys = new Set<string>();

	const addText = (raw?: string) => {
		if (!raw) return;
		const norm = normalizeLookupText(raw);
		if (!norm) return;
		exactKeys.add(norm);
		// Only add phonetic holdout keys for multi-word phrases (>= 10 chars) to avoid over-blocking single words
		if (norm.includes(' ') && norm.length >= 10) {
			const phon = normalizeAlemannicPhonetic(norm);
			if (phon.length >= 8) phoneticKeys.add(phon);
		}
	};

	for (const rec of evalRecords) {
		addText(rec.de);
		addText(rec.bs);
		addText(rec.bs_modern);
		addText(rec.bs_traditional);
		for (const v of rec.variants?.de ?? []) addText(v);
		for (const v of rec.variants?.bs_modern ?? []) addText(v);
		for (const v of rec.variants?.bs_traditional ?? []) addText(v);
	}

	return { exactKeys, phoneticKeys };
}

/**
 * Returns true if any text in a candidate triple overlaps the held-out evaluation set.
 */
export function overlapsHoldout(
	triple: Pick<ParallelTriple,'de'|'bsModern'|'bsTraditional'|'entryType'|'variantsModern'|'variantsTraditional'>,
	holdout: { exactKeys: Set<string>; phoneticKeys: Set<string> }
): boolean {
	const texts = [triple.de, triple.bsModern, triple.bsTraditional,...(triple.variantsModern??[]),...(triple.variantsTraditional??[])];
	for (const raw of texts) {
		const norm = normalizeLookupText(raw);
		if (!norm) continue;
		if (holdout.exactKeys.has(norm)) {
			// Allow single-word vocabulary items unless they are exact held-out single-word eval items
			// (exactKeys contains held-out single-word eval items too, so blocking exact matches is always safe)
			return true;
		}
		if (triple.entryType === 'phrase' && norm.includes(' ') && norm.length >= 10) {
			const phon = normalizeAlemannicPhonetic(norm);
			if (phon.length >= 8 && holdout.phoneticKeys.has(phon)) {
				return true;
			}
		}
	}
	return false;
}

/**
 * Deterministic quality gate for a parallel DE <-> Modern <-> Traditional triple.
 * Verifies license hygiene, PII safety, dialect purity (dialectCheck.ts),
 * High German purity (checkBsToDeOutput), and length ratio sanity.
 */
export function validateTrainingTriple(triple: ParallelTriple): ValidationResult {
	const reasons: string[] = [];
	let score = 100;

	const de = triple.de?.trim() ?? '';
	const mod = triple.bsModern?.trim() ?? '';
	const trad = triple.bsTraditional?.trim() ?? '';

	if (!de || (!mod && !trad)) {
		return { ok: false, score: 0, reasons: ['Leeres Feld (de/bsModern/bsTraditional)'], tags: [] };
	}

	if (!isOpenCompatibleLicense(triple.sourceLicense)) {
		reasons.push(`Lizenz nicht CC BY-SA 4.0-kompatibel: ${triple.sourceLicense || 'fehlt'}`);
		score -= 100;
	}

	if (WIKI_MARKUP_RE.test(de) || WIKI_MARKUP_RE.test(mod) || WIKI_MARKUP_RE.test(trad)) {
		reasons.push('Wiki- oder Markup-Artefakte enthalten');
		score -= 60;
	}

	const pii = checkForSensitiveData(de,mod,trad,...(triple.variantsModern??[]),...(triple.variantsTraditional??[]));
	if (!pii.ok) {
		reasons.push(...pii.reasons);
		score -= 100;
	}

	// Length ratio sanity check for multi-word sentences (catches truncated/hallucinated translations)
	if (triple.entryType === 'phrase' && de.length >= 15) {
		const modRatio = mod.length / de.length;
		const tradRatio = trad.length / de.length;
		if ((mod&&(modRatio < 0.45 || modRatio > 1.9))||(trad&&(tradRatio<0.45||tradRatio>1.9))) {
			reasons.push(`Unplausibles Längenverhältnis (mod=${modRatio.toFixed(2)}, trad=${tradRatio.toFixed(2)})`);
			score -= 50;
		}
	}

	// Strict Basel dialect checks on both target styles
	const modCheck = checkDialectOutput(mod, 'modern', de);
	if (!modCheck.ok) {
		reasons.push(...modCheck.violations.map((v) => `Modern: ${v.hint}`));
		score -= 35 * modCheck.violations.length;
	}

	const tradCheck = checkDialectOutput(trad, 'traditional', de);
	if (!tradCheck.ok) {
		reasons.push(...tradCheck.violations.map((v) => `Traditionell: ${v.hint}`));
		score -= 35 * tradCheck.violations.length;
	}

	// High German reference must not contain untranslated Basel/Swiss dialect words
	const deCheck = checkBsToDeOutput(de, mod,undefined,'ch');
	if (!deCheck.ok) {
		reasons.push(...deCheck.violations.map((v) => `DE: ${v.hint}`));
		score -= 30 * deCheck.violations.length;
	}

	const analysis = analyzeBaselLinguistics({
		sourceText: de,
		targetText: trad,
		direction: 'de-to-bs',
		style: 'traditional'
	});

	const clampedScore = Math.max(0, Math.min(100, score));
	return {
		ok: reasons.length === 0,
		score: clampedScore,
		reasons,
		tags: analysis.tags
	};
}

/**
 * Deterministic round-trip verifier for synthetic / back-translated triples.
 * Evaluates semantic preservation between original text and back-translated text.
 */
export function verifyRoundTrip(
	original: string,
	roundTripped: string,
	options: { minChrF?: number; minSimilarity?: number } = {}
): { ok: boolean; chrF: number; similarity: number } {
	const minChrF = options.minChrF ?? 62;
	const minSimilarity = options.minSimilarity ?? 0.52;
	const chrF = computeChrF(roundTripped, original);
	const similarity = alemannicSimilarity(original, roundTripped);
	return {
		ok: chrF >= minChrF || similarity >= minSimilarity,
		chrF,
		similarity
	};
}

/**
 * Deterministic 32-bit FNV-1a hash for reproducible train/val splits across runs.
 */
export function stableHash(str: string): number {
	let h = 0x811c9dc5;
	for (let i = 0; i < str.length; i++) {
		h ^= str.charCodeAt(i);
		h = Math.imul(h, 0x01000193);
	}
	return h >>> 0;
}

/**
 * Assigns a triple deterministically to 'train' or 'val' based on normalized German text.
 */
export function assignSplit(de: string, valRatio = 0.08): 'train' | 'val' {
	const key = normalizeLookupText(de);
	const bucket = (stableHash(key) % 10_000) / 10_000;
	return bucket < valRatio ? 'val' : 'train';
}

/**
 * Compact system prompt for fine-tuned edge SLMs (Qwen3-0.6B / LFM2.5-350M).
 * Intentionally short (~35 tokens) so on-device CPU/WebGPU inference is fast.
 */
export const COMPACT_SFT_SYSTEM_PROMPT =
	'Du bist Bebbisch-MT, der Basler Mundart-Übersetzer. Antworte ausschliesslich mit der präzisen Übersetzung ohne Erklärungen.';

export function formatCompactUserPrompt(
	text: string,
	direction: 'de-to-bs' | 'bs-to-de',
	style: DialectStyle
): string {
	if (direction === 'bs-to-de') {
		return `[BS→DE] ${text}`;
	}
	return style === 'traditional' ? `[DE→BS:trad] ${text}` : `[DE→BS:mod] ${text}`;
}

/**
 * Expands a verified parallel triple into multi-task Seq2Seq records for ByT5-small.
 * Uses explicit task control tokens:
 *   <de2bs_mod>, <de2bs_trad>, <bs2de>, <mod2trad>, <trad2mod>
 */
export function toByT5Samples(
	triple: ParallelTriple,
	options: { includeStyleTransfer?: boolean; includeVariants?: boolean } = {}
): Seq2SeqSample[] {
	const includeStyleTransfer = options.includeStyleTransfer ?? true;
	const includeVariants = options.includeVariants ?? true;
	const baseWeight =
		triple.weight ??
		(triple.status === 'verified' ? 1.5 : triple.status === 'community' ? 1.0 : 0.8);

	const out: Seq2SeqSample[] = [
		{
			id: `${triple.id}:de2bs_mod`,
			task: 'de2bs_modern',
			input: `<de2bs_mod> ${triple.de}`,
			target: triple.bsModern,
			weight: baseWeight,
			source: triple.sourceName,
			license: triple.sourceLicense
		},
		{
			id: `${triple.id}:de2bs_trad`,
			task: 'de2bs_trad',
			input: `<de2bs_trad> ${triple.de}`,
			target: triple.bsTraditional,
			weight: baseWeight,
			source: triple.sourceName,
			license: triple.sourceLicense
		},
		{
			id: `${triple.id}:bs2de_mod`,
			task: 'bs2de',
			input: `<bs2de> ${triple.bsModern}`,
			target: triple.de,
			weight: baseWeight,
			source: triple.sourceName,
			license: triple.sourceLicense
		}
	];

	if (normalizeLookupText(triple.bsTraditional) !== normalizeLookupText(triple.bsModern)) {
		out.push({
			id: `${triple.id}:bs2de_trad`,
			task: 'bs2de',
			input: `<bs2de> ${triple.bsTraditional}`,
			target: triple.de,
			weight: baseWeight,
			source: triple.sourceName,
			license: triple.sourceLicense
		});

		if (includeStyleTransfer && triple.bsModern && triple.bsTraditional) {
			out.push(
				{
					id: `${triple.id}:mod2trad`,
					task: 'modern2trad',
					input: `<mod2trad> ${triple.bsModern}`,
					target: triple.bsTraditional,
					weight: Math.round(baseWeight * 0.7 * 100) / 100,
					source: triple.sourceName,
					license: triple.sourceLicense
				},
				{
					id: `${triple.id}:trad2mod`,
					task: 'trad2modern',
					input: `<trad2mod> ${triple.bsTraditional}`,
					target: triple.bsModern,
					weight: Math.round(baseWeight * 0.7 * 100) / 100,
					source: triple.sourceName,
					license: triple.sourceLicense
				}
			);
		}
	}

	if (includeVariants) {
		const variantWeight = Math.round(baseWeight * 0.65 * 100) / 100;
		for (const [idx, v] of (triple.variantsModern ?? []).entries()) {
			const clean = v?.trim();
			if (!clean || normalizeLookupText(clean) === normalizeLookupText(triple.bsModern)) continue;
			if (!checkDialectOutput(clean, 'modern', triple.de).ok) continue;
			out.push({
				id: `${triple.id}:bs2de_vmod_${idx}`,
				task: 'bs2de',
				input: `<bs2de> ${clean}`,
				target: triple.de,
				weight: variantWeight,
				source: triple.sourceName,
				license: triple.sourceLicense
			});
		}
		for (const [idx, v] of (triple.variantsTraditional ?? []).entries()) {
			const clean = v?.trim();
			if (!clean || normalizeLookupText(clean) === normalizeLookupText(triple.bsTraditional)) continue;
			if (!checkDialectOutput(clean, 'traditional', triple.de).ok) continue;
			out.push({
				id: `${triple.id}:bs2de_vtrad_${idx}`,
				task: 'bs2de',
				input: `<bs2de> ${clean}`,
				target: triple.de,
				weight: variantWeight,
				source: triple.sourceName,
				license: triple.sourceLicense
			});
		}
	}

	return out.filter(r=>(!triple.allowedTasks || triple.allowedTasks.includes(r.task)) && r.target && r.input.split(' ').slice(1).join(' ').trim());
}

/**
 * Expands a verified parallel triple into compact Chat SFT records for Qwen3-0.6B / LFM2.5.
 */
export function toChatSftSamples(triple: ParallelTriple): ChatSftSample[] {
	const baseWeight =
		triple.weight ??
		(triple.status === 'verified' ? 1.5 : triple.status === 'community' ? 1.0 : 0.8);

	const out: ChatSftSample[] = [
		{
			id: `${triple.id}:sft_de2bs_mod`,
			task: 'de2bs_modern',
			messages: [
				{ role: 'system', content: COMPACT_SFT_SYSTEM_PROMPT },
				{ role: 'user', content: formatCompactUserPrompt(triple.de, 'de-to-bs', 'modern') },
				{ role: 'assistant', content: triple.bsModern }
			],
			weight: baseWeight,
			source: triple.sourceName,
			license: triple.sourceLicense
		},
		{
			id: `${triple.id}:sft_de2bs_trad`,
			task: 'de2bs_trad',
			messages: [
				{ role: 'system', content: COMPACT_SFT_SYSTEM_PROMPT },
				{ role: 'user', content: formatCompactUserPrompt(triple.de, 'de-to-bs', 'traditional') },
				{ role: 'assistant', content: triple.bsTraditional }
			],
			weight: baseWeight,
			source: triple.sourceName,
			license: triple.sourceLicense
		},
		{
			id: `${triple.id}:sft_bs2de_mod`,
			task: 'bs2de',
			messages: [
				{ role: 'system', content: COMPACT_SFT_SYSTEM_PROMPT },
				{ role: 'user', content: formatCompactUserPrompt(triple.bsModern, 'bs-to-de', 'modern') },
				{ role: 'assistant', content: triple.de }
			],
			weight: baseWeight,
			source: triple.sourceName,
			license: triple.sourceLicense
		}
	];

	if (normalizeLookupText(triple.bsTraditional) !== normalizeLookupText(triple.bsModern)) {
		out.push({
			id: `${triple.id}:sft_bs2de_trad`,
			task: 'bs2de',
			messages: [
				{ role: 'system', content: COMPACT_SFT_SYSTEM_PROMPT },
				{ role: 'user', content: formatCompactUserPrompt(triple.bsTraditional, 'bs-to-de', 'traditional') },
				{ role: 'assistant', content: triple.de }
			],
			weight: baseWeight,
			source: triple.sourceName,
			license: triple.sourceLicense
		});
	}

	return out.filter(r=>(!triple.allowedTasks || triple.allowedTasks.includes(r.task)) && r.messages[2].content && r.messages[1].content.split(' ').slice(1).join(' ').trim());
}

/**
 * Expands a phrase triple into GRPO/RLVR prompt records with references for verifiable reward training.
 */
export function toGrpoPrompts(triple: ParallelTriple): GrpoPromptSample[] {
	const modRefs = [triple.bsModern, ...(triple.variantsModern ?? [])].filter(Boolean);
	const tradRefs = [triple.bsTraditional, ...(triple.variantsTraditional ?? [])].filter(Boolean);

	const out: GrpoPromptSample[] = [
		{
			id: `${triple.id}:grpo_de2bs_mod`,
			direction: 'de-to-bs',
			style: 'modern',
			sourceText: triple.de,
			prompt: formatCompactUserPrompt(triple.de, 'de-to-bs', 'modern'),
			references: modRefs,
			source: triple.sourceName
		},
		{
			id: `${triple.id}:grpo_de2bs_trad`,
			direction: 'de-to-bs',
			style: 'traditional',
			sourceText: triple.de,
			prompt: formatCompactUserPrompt(triple.de, 'de-to-bs', 'traditional'),
			references: tradRefs,
			source: triple.sourceName
		},
		{
			id: `${triple.id}:grpo_bs2de_mod`,
			direction: 'bs-to-de',
			style: 'modern',
			sourceText: triple.bsModern,
			prompt: formatCompactUserPrompt(triple.bsModern, 'bs-to-de', 'modern'),
			references: [triple.de],
			source: triple.sourceName
		}
	];

	if (normalizeLookupText(triple.bsTraditional) !== normalizeLookupText(triple.bsModern)) {
		out.push({
			id: `${triple.id}:grpo_bs2de_trad`,
			direction: 'bs-to-de',
			style: 'traditional',
			sourceText: triple.bsTraditional,
			prompt: formatCompactUserPrompt(triple.bsTraditional, 'bs-to-de', 'traditional'),
			references: [triple.de],
			source: triple.sourceName
		});
	}

	return out.filter(r=>{
		const task=r.direction==='bs-to-de'?'bs2de':r.style==='modern'?'de2bs_modern':'de2bs_trad';
		return r.sourceText && r.references.length && (!triple.allowedTasks || triple.allowedTasks.includes(task));
	});
}
