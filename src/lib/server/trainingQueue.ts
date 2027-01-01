import rawPrompts from '../../../data/training-prompts.json';
import { normalizeLookupText } from '$lib/shared/alemannicPhonetics';
import { deckCoverage, listReviewQueueEntries } from './db';
import type { EntryRow } from './db/schema';

export type TrainingPromptCategory =
	'alltag' | 'essen' | 'unterwegs' | 'familie' | 'arbeit' | 'gefuehle' | 'redewendungen';

export interface TrainingPrompt {
	id: string;
	entryType: 'word' | 'phrase';
	category: TrainingPromptCategory;
	de: string;
	missing?: 'modern' | 'traditional';
	existingForm?: string;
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
		pendingCount: number;
		communityCount: number;
		missingCount: number;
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
export async function loadTrainingDeck(
	options: {
		shuffle?: boolean;
		reviewLimit?: number;
	} = {}
): Promise<TrainingDeckSnapshot> {
	const [knownDe, reviewEntries] = await Promise.all([
		deckCoverage(),
		listReviewQueueEntries(options.reviewLimit ?? 60)
	]);

	let completedCount = 0,
		pendingCount = 0,
		communityCount = 0,
		missingCount = 0;
	const openPrompts: TrainingPrompt[] = [];
	for (const p of ALL_PROMPTS) {
		const c = knownDe.get(normalizeLookupText(p.de));
		if (!c) {
			openPrompts.push(p);
			continue;
		}
		const stage = Math.min(c.modern, c.traditional);
		if (stage === 3) completedCount++;
		else if (Math.max(c.modern, c.traditional) === 1 || stage === 1) pendingCount++;
		else communityCount++;
		if (!stage) {
			missingCount++;
			const missing = c.modern ? 'traditional' : 'modern';
			const existingForm = missing === 'traditional' ? c.publicModern : c.publicTraditional;
			openPrompts.push({
				...p,
				missing,
				...(existingForm ? { existingForm } : {})
			});
		}
	}
	const orderedPrompts = options.shuffle ? shuffleCopy(openPrompts) : openPrompts;

	const openWords = openPrompts.filter((p) => p.entryType === 'word').length;
	const openPhrases = openPrompts.filter((p) => p.entryType === 'phrase').length;

	return {
		prompts: orderedPrompts,
		reviewEntries,
		stats: {
			totalDeckSize: ALL_PROMPTS.length,
			completedCount,
			pendingCount,
			communityCount,
			missingCount,
			openTotal: openPrompts.length,
			openWords,
			openPhrases,
			reviewCount: reviewEntries.length
		}
	};
}
