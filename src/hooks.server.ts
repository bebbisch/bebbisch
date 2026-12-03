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
	return resolve(event);
};
