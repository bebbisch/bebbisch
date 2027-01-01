import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { resolveVoterActor } from '$lib/server/auth';
import { voteEntry } from '$lib/server/db';
import { checkRateLimit, resolveClientIp } from '$lib/server/rateLimit';

export const POST: RequestHandler = async (event) => {
	const { params, request, cookies, url } = event;
	const rl = checkRateLimit(`vote:${resolveClientIp(event)}`, 60, 60_000);
	if (!rl.allowed) {
		return json(
			{ error: 'Zu viele Stimmen in kurzer Zeit. Bitte kurz warten.' },
			{ status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
		);
	}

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

	const { style, value } = body;
	if ((style !== 'modern' && style !== 'traditional') || typeof value !== 'string' || !value.trim())
		return json({ error: 'Bitte konkrete Form angeben.' }, { status: 400 });
	const voter = resolveVoterActor(cookies, url.protocol === 'https:');
	const entry = await voteEntry(id, vote, style, value, voter);
	if (entry === 'duplicate')
		return json({ error: 'Für diese Form hast du bereits abgestimmt.', duplicate: true }, { status: 409 });
	if (!entry) {
		return json({ error: 'Eintrag nicht gefunden.' }, { status: 404 });
	}

	return json({ entry });
};
