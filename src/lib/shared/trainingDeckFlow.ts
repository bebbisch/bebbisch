export type DeckStyleChoice = 'modern' | 'traditional' | 'both';
export type DeckEntryTypeTab = 'word' | 'phrase' | 'mixed' | 'review';

export interface FilterableDeckPrompt {
	id: string;
	entryType: 'word' | 'phrase';
	category: string;
	missing?: 'modern' | 'traditional';
	existingForm?: string;
}

/**
 * A card with `missing: 'traditional'` already has a Modern form and only needs Traditional,
 * so it should only appear when the user chose `'traditional'` or `'both'` (never `'modern'`).
 */
export function promptMatchesStyleChoice(
	prompt: Pick<FilterableDeckPrompt, 'missing'>,
	styleChoice: DeckStyleChoice
): boolean {
	if (!prompt.missing || styleChoice === 'both') return true;
	return prompt.missing === styleChoice;
}

/**
 * Pure, race-free resolution of which dialect input field(s) a card must render.
 * If a card is only missing one specific style, ONLY that style's input is active —
 * preventing any mismatch between "Noch gesucht · Traditionell" and a Modern input box.
 */
export function resolveCardStyle(
	prompt: Pick<FilterableDeckPrompt, 'missing'> | null | undefined,
	styleChoice: DeckStyleChoice
): DeckStyleChoice {
	return prompt?.missing ?? styleChoice;
}

export function filterDeckPrompts<T extends FilterableDeckPrompt>(
	prompts: T[],
	options: {
		skippedIds: Record<string, boolean>;
		activeTab: DeckEntryTypeTab;
		category: string;
		styleChoice: DeckStyleChoice;
	}
): T[] {
	return prompts.filter((p) => {
		if (options.skippedIds[p.id]) return false;
		if (options.activeTab === 'word' && p.entryType !== 'word') return false;
		if (options.activeTab === 'phrase' && p.entryType !== 'phrase') return false;
		if (options.category !== 'all' && p.category !== options.category) return false;
		if (!promptMatchesStyleChoice(p, options.styleChoice)) return false;
		return true;
	});
}

/**
 * Counts how many unskipped prompts in the current tab & category are hidden solely
 * because they need the opposite dialect style (e.g. user selected Modern, remaining cards need Traditional).
 */
export function countOppositeStylePrompts<T extends FilterableDeckPrompt>(
	prompts: T[],
	options: {
		skippedIds: Record<string, boolean>;
		activeTab: DeckEntryTypeTab;
		category: string;
		styleChoice: DeckStyleChoice;
	}
): { oppositeStyle: 'modern' | 'traditional' | null; count: number } {
	if (options.styleChoice === 'both') return { oppositeStyle: null, count: 0 };
	const oppositeStyle = options.styleChoice === 'modern' ? 'traditional' : 'modern';
	const count = prompts.filter((p) => {
		if (options.skippedIds[p.id]) return false;
		if (options.activeTab === 'word' && p.entryType !== 'word') return false;
		if (options.activeTab === 'phrase' && p.entryType !== 'phrase') return false;
		if (options.category !== 'all' && p.category !== options.category) return false;
		return p.missing === oppositeStyle;
	}).length;
	return { oppositeStyle, count };
}
