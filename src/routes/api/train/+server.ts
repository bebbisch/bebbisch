import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { loadTrainingDeck } from '$lib/server/trainingQueue';

export const GET: RequestHandler = async () => {
	const deck = await loadTrainingDeck({ shuffle: true, reviewLimit: 60 });
	return json(deck);
};
