import rawPrompts from '../../../data/training-prompts.json';
import { normalizeLookupText } from '$lib/shared/alemannicPhonetics';
import { getKnownDeNormalizedSet, listReviewQueueEntries } from './db';
import type { EntryRow } from './db/schema';

export type TrainingPromptCategory =
	| 'alltag'
	| 'essen'
	| 'unterwegs'
	| 'familie'
	| 'arbeit'
	| 'gefuehle'
	| 'redewendungen';

export interface TrainingPrompt {
	id: string;
	entryType: 'word' | 'phrase';
	category: TrainingPromptCategory;
	de: string;
}

export interface TrainingDeckSnapshot {
	prompts: TrainingPrompt[];
	reviewEntries: EntryRow[];
	stats: {
		totalDeckSize: number;
		completedCount: number;
		openTotal: number;
		openWords: number;
		openPhrases: number;
		reviewCount: number;
	};
}

const ALL_PROMPTS = rawPrompts as TrainingPrompt[];

function shuffleCopy<T>(items: T[]): T[] {
	const copy = [...items];
	for (let i = copy.length - 1; i > 0; i--) {
		const j = Math.floor(Math.random() * (i + 1));
		[copy[i], copy[j]] = [copy[j], copy[i]];
	}
	return copy;
}

/**
 * Computes the live open training deck by filtering curated prompts against all
 * already-stored `entries` (verified, community, and pending), plus unverified
 * community entries ready for 1-click verification.
 */
export async function loadTrainingDeck(options: {
	shuffle?: boolean;
	reviewLimit?: number;
} = {}): Promise<TrainingDeckSnapshot> {
	const [knownDe, reviewEntries] = await Promise.all([
		getKnownDeNormalizedSet(),
		listReviewQueueEntries(options.reviewLimit ?? 60)
	]);

	const openPrompts = ALL_PROMPTS.filter((p) => !knownDe.has(normalizeLookupText(p.de)));
	const orderedPrompts = options.shuffle ? shuffleCopy(openPrompts) : openPrompts;

	const openWords = openPrompts.filter((p) => p.entryType === 'word').length;
	const openPhrases = openPrompts.filter((p) => p.entryType === 'phrase').length;

	return {
		prompts: orderedPrompts,
		reviewEntries,
		stats: {
			totalDeckSize: ALL_PROMPTS.length,
			completedCount: ALL_PROMPTS.length - openPrompts.length,
			openTotal: openPrompts.length,
			openWords,
			openPhrases,
			reviewCount: reviewEntries.length
		}
	};
}
