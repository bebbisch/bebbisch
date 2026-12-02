import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createSuggestion, listSuggestions } from '$lib/server/db';

export const GET: RequestHandler = async () => {
	const suggestions = await listSuggestions(30);
	return json({ suggestions });
};

export const POST: RequestHandler = async ({ request }) => {
	let body: Record<string, unknown>;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Ungültiges JSON.' }, { status: 400 });
	}

	const sourceText = typeof body.sourceText === 'string' ? body.sourceText.trim() : '';
	const proposedTranslation =
		typeof body.proposedTranslation === 'string' ? body.proposedTranslation.trim() : '';
	const direction = body.direction === 'bs-to-de' ? 'bs-to-de' : 'de-to-bs';
	const dialectStyle = body.dialectStyle === 'traditional' ? 'traditional' : 'modern';
	const notes = typeof body.notes === 'string' ? body.notes.trim() : '';
	const authorName = typeof body.authorName === 'string' ? body.authorName.trim() : 'Anonym';
	const entryId = typeof body.entryId === 'number' ? body.entryId : null;

	if (!sourceText || !proposedTranslation) {
		return json(
			{ error: 'Bitte gib Ausgangstext und deinen Verbesserungsvorschlag an.' },
			{ status: 400 }
		);
	}

	const suggestion = await createSuggestion({
		entryId,
		sourceText,
		direction,
		dialectStyle,
		proposedTranslation,
		notes,
		authorName
	});

	return json({ suggestion }, { status: 201 });
};
