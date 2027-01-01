import type { Handle, ServerInit } from '@sveltejs/kit';
import { getSessionUser } from '$lib/server/auth';
import { getDb } from '$lib/server/db';

export const init: ServerInit = async () => {
	try {
		await getDb();
	} catch (err) {
		console.warn('[bebbisch] DB-Initialisierung beim Start verzögert (wird beim nächsten Request wiederholt):', err);
	}
};

export const handle: Handle = async ({ event, resolve }) => {
	event.locals.user = getSessionUser(event.cookies);
	const response = await resolve(event);
	if (!response.headers.has('x-content-type-options')) {
		response.headers.set('x-content-type-options', 'nosniff');
	}
	if (!response.headers.has('referrer-policy')) {
		response.headers.set('referrer-policy', 'strict-origin-when-cross-origin');
	}
	if (!response.headers.has('x-frame-options')) {
		response.headers.set('x-frame-options', 'DENY');
	}
	if (!response.headers.has('permissions-policy')) {
		response.headers.set('permissions-policy', 'camera=(), geolocation=()');
	}
	return response;
};
