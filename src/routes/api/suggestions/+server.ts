import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createSuggestion, listPendingSuggestions } from '$lib/server/db';
import { checkForSensitiveData } from '$lib/shared/pii';

export const GET: RequestHandler = async ({ locals }) => {
	// Never expose unmoderated suggestions publicly (privacy protection)
	if (!locals.user?.isModerator) {
		return json({ error: 'Anmeldung als Moderator erforderlich.' }, { status: 401 });
	}
	const suggestions = await listPendingSuggestions(100);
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
	const rawKind = body.kind === 'variant' ? 'variant' : 'correction';
	const rawNotes = typeof body.notes === 'string' ? body.notes.trim() : '';
	const notes =
		rawKind === 'variant'
			? rawNotes
				? `[Variante] ${rawNotes}`
				: '[Variante]'
			: rawNotes;
	const authorName = typeof body.authorName === 'string' ? body.authorName.trim() : 'Anonym';
	const entryId = typeof body.entryId === 'number' ? body.entryId : null;

	if (!sourceText || !proposedTranslation) {
		return json(
			{ error: 'Bitte Ausgangstext und Vorschlag eingeben.' },
			{ status: 400 }
		);
	}

	const pii = checkForSensitiveData(sourceText, proposedTranslation, notes);
	if (!pii.ok) {
		return json(
			{
				error: `Datenschutz: ${pii.reasons.join(' · ')}. Bitte ohne persönliche Daten.`
			},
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

	return json({ suggestion, pending: true }, { status: 201 });
};
