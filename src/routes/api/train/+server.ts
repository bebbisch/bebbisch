import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { loadTrainingDeck } from '$lib/server/trainingQueue';
import { getTrainingReadiness } from '$lib/server/trainingReadiness';

export const GET: RequestHandler = async () => {
	const [deck, trainingReadiness] = await Promise.all([
		loadTrainingDeck({ shuffle: true, reviewLimit: 60 }),
		getTrainingReadiness()
	]);
	return json({ ...deck, trainingReadiness });
};
