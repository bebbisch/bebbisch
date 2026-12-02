import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { voteEntry } from '$lib/server/db';

export const POST: RequestHandler = async ({ params, request }) => {
	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) {
		return json({ error: 'Ungültige ID.' }, { status: 400 });
	}

	let body: Record<string, unknown>;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Ungültiges JSON.' }, { status: 400 });
	}

	const vote = body.vote === 'down' ? 'down' : body.vote === 'up' ? 'up' : null;
	if (!vote) {
		return json({ error: 'vote muss "up" oder "down" sein.' }, { status: 400 });
	}

	const entry = await voteEntry(id, vote);
	if (!entry) {
		return json({ error: 'Eintrag nicht gefunden.' }, { status: 404 });
	}

	return json({ entry });
};
