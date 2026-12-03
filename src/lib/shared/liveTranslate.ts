import {
	alemannicSimilarity,
	normalizeAlemannicPhonetic,
	normalizeLookupText
} from './alemannicPhonetics.ts';

export interface LiveTranslatePlan {
	shouldTranslate: boolean;
	delayMs: number;
}

const WORD_BOUNDARY_RE = /[\s.,!?;:…)]$/;

/**
 * Computes whether and after what delay automatic live translation should trigger.
 *
 * Goals:
 * - Never fire on empty input or 1-character fragments while starting to type.
 * - Skip duplicate requests when trailing spaces/edits leave the trimmed query unchanged.
 * - Translate promptly on paste (120 ms) or once a word/sentence boundary is typed (350 ms).
 * - While mid-word, wait for a natural pause (950 ms) so half-typed words do not trigger
 *   jittery UI updates or unnecessary server CPU ONNX inference.
 */
export function computeLiveTranslatePlan(params: {
	rawText: string;
	lastTranslatedKey: string;
	currentKey: string;
	inputType?: string;
}): LiveTranslatePlan {
	const trimmed = params.rawText.trim();
	if (trimmed.length < 2) {
		return { shouldTranslate: false, delayMs: 0 };
	}

	if (params.lastTranslatedKey && params.lastTranslatedKey === params.currentKey) {
		return { shouldTranslate: false, delayMs: 0 };
	}

	if (params.inputType === 'insertFromPaste') {
		return { shouldTranslate: true, delayMs: 120 };
	}

	if (WORD_BOUNDARY_RE.test(params.rawText)) {
		return { shouldTranslate: true, delayMs: 350 };
	}

	return { shouldTranslate: true, delayMs: 950 };
}

export interface DirectionHint {
	suggestedDirection: 'de-to-bs' | 'bs-to-de';
	matchedTerm: string;
	translatedTerm: string;
}

export interface DirectionHintEntry {
	de: string;
	bsModern: string;
	bsTraditional: string;
	variantsModern?: string[];
	variantsTraditional?: string[];
}

/**
 * Checks whether the user likely typed into the wrong language direction
 * (e.g. typing Basel «Nastuch» / «Baaräbli» while «Hochdeutsch → Basler Mundart» is selected,
 * or High German «Taschentuch» while «Basler Mundart → Hochdeutsch» is selected).
 */
export function detectDirectionHint(
	inputText: string,
	currentDirection: 'de-to-bs' | 'bs-to-de',
	style: 'modern' | 'traditional',
	entries: DirectionHintEntry[]
): DirectionHint | null {
	const norm = normalizeLookupText(inputText);
	if (!norm || norm.length < 3 || norm.split(' ').length > 4) return null;

	const phonQuery = normalizeAlemannicPhonetic(norm);

	// First ensure input does NOT already match the currently selected source language
	for (const entry of entries) {
		if (currentDirection === 'de-to-bs') {
			if (normalizeLookupText(entry.de) === norm) return null;
		} else {
			const bsForms = [
				entry.bsModern,
				entry.bsTraditional,
				...(entry.variantsModern ?? []),
				...(entry.variantsTraditional ?? [])
			];
			for (const f of bsForms) {
				if (normalizeLookupText(f) === norm) return null;
			}
		}
	}

	let best: { score: number; hint: DirectionHint } | null = null;

	for (const entry of entries) {
		if (currentDirection === 'de-to-bs') {
			// Check if input matches a Basel form (exact, phonetic, or strong fuzzy variant like Nastuch ≈ Nastuech)
			const bsForms = [
				entry.bsModern,
				entry.bsTraditional,
				...(entry.variantsModern ?? []),
				...(entry.variantsTraditional ?? [])
			].filter(Boolean);

			for (const form of bsForms) {
				const fn = normalizeLookupText(form);
				if (!fn || fn.length < 3) continue;
				// Ignore identical DE == BS loanwords (e.g. "Hallo", "Kaffee")
				if (normalizeLookupText(entry.de) === fn) continue;

				let score = 0;
				if (fn === norm) {
					score = 1.0;
				} else if (phonQuery.length >= 4 && normalizeAlemannicPhonetic(fn) === phonQuery) {
					score = 0.94;
				} else if (norm.length >= 5 && fn.length >= 5) {
					const sim = alemannicSimilarity(norm, fn);
					if (sim >= 0.72) score = sim;
				}

				if (score > (best?.score ?? 0)) {
					best = {
						score,
						hint: {
							suggestedDirection: 'bs-to-de',
							matchedTerm: form,
							translatedTerm: entry.de
						}
					};
				}
			}
		} else {
			// Check if input matches a High German form while in BS -> DE mode
			const dn = normalizeLookupText(entry.de);
			if (!dn || dn.length < 3) continue;
			const target = style === 'traditional' ? entry.bsTraditional : entry.bsModern;
			if (normalizeLookupText(target) === dn) continue;

			let score = 0;
			if (dn === norm) {
				score = 1.0;
			} else if (norm.length >= 5 && dn.length >= 5) {
				const sim = alemannicSimilarity(norm, dn);
				if (sim >= 0.82) score = sim;
			}

			if (score > (best?.score ?? 0)) {
				best = {
					score,
					hint: {
						suggestedDirection: 'de-to-bs',
						matchedTerm: entry.de,
						translatedTerm: target
					}
				};
			}
		}
	}

	return best ? best.hint : null;
}

