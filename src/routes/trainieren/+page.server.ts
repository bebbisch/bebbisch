import type { PageServerLoad } from './$types';
import { loadTrainingDeck } from '$lib/server/trainingQueue';
import { isLocalOnnxConfigured, isLlmConfigured } from '$lib/server/translator';

export const load: PageServerLoad = async ({ locals }) => {
	const deck = await loadTrainingDeck({ shuffle: true, reviewLimit: 60 });

	return {
		...deck,
		hasAiSuggest: isLocalOnnxConfigured() || isLlmConfigured(),
		isModerator: Boolean(locals.user?.isModerator),
		moderatorName: locals.user?.name ?? ''
	};
};
