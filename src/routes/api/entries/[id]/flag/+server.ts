import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { flagEntry } from '$lib/server/db';

export const POST: RequestHandler = async ({ params }) => {
	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) {
		return json({ error: 'Ungültige ID.' }, { status: 400 });
	}

	const entry = await flagEntry(id);
	if (!entry) {
		return json({ error: 'Eintrag nicht gefunden.' }, { status: 404 });
	}

	return json({ ok: true, hidden: entry.status === 'pending' });
};
