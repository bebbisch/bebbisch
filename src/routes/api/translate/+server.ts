import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	translateOnServer,
	type DialectStyle,
	type TranslationDirection
} from '$lib/server/translator';

export const POST: RequestHandler = async ({ request }) => {
	let body: Record<string, unknown>;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Ungültiges JSON.' }, { status: 400 });
	}

	const text = typeof body.text === 'string' ? body.text.trim() : '';
	const direction: TranslationDirection =
		body.direction === 'bs-to-de' ? 'bs-to-de' : 'de-to-bs';
	const style: DialectStyle = body.style === 'traditional' ? 'traditional' : 'modern';

	if (!text) {
		return json({ error: 'Bitte gib einen Text zum Übersetzen ein.' }, { status: 400 });
	}
	if (text.length > 2000) {
		return json({ error: 'Text ist zu lang (max. 2000 Zeichen).' }, { status: 400 });
	}

	const result = await translateOnServer(text, direction, style);
	return json(result);
};
