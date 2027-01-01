import type { PageServerLoad } from './$types';
import { loadTrainingDeck } from '$lib/server/trainingQueue';
import { getTrainingReadiness } from '$lib/server/trainingReadiness';
import { isLocalOnnxConfigured, isLlmConfigured } from '$lib/server/translator';

export const load: PageServerLoad = async ({ locals }) => {
	const [deck, trainingReadiness] = await Promise.all([
		loadTrainingDeck({ shuffle: true, reviewLimit: 60 }),
		getTrainingReadiness()
	]);

	return {
		...deck,
		trainingReadiness,
		hasAiSuggest: isLocalOnnxConfigured() || isLlmConfigured(),
		isModerator: Boolean(locals.user?.isModerator),
		moderatorName: locals.user?.name ?? ''
	};
};
