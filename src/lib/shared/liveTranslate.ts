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
