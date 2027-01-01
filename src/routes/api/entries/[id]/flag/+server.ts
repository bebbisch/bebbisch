import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { resolveVoterActor } from '$lib/server/auth';
import { flagEntry } from '$lib/server/db';
import { checkRateLimit, resolveClientIp } from '$lib/server/rateLimit';

export const POST: RequestHandler = async (event) => {
	const { params, cookies, url } = event;
	const rl = checkRateLimit(`flag:${resolveClientIp(event)}`, 20, 60_000);
	if (!rl.allowed) {
		return json(
			{ error: 'Zu viele Meldungen in kurzer Zeit. Bitte kurz warten.' },
			{ status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
		);
	}

	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) {
		return json({ error: 'Ungültige ID.' }, { status: 400 });
	}

	const reporter = resolveVoterActor(cookies, url.protocol === 'https:');
	const entry = await flagEntry(id, reporter);
	if (!entry) {
		return json({ error: 'Eintrag nicht gefunden.' }, { status: 404 });
	}

	return json({ ok: true, hidden: entry.status === 'pending', flags: entry.flags });
};
