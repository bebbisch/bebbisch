import { forms, sourceForms } from '$lib/shared/lexicon';
import { normalizeLookupText } from '$lib/shared/alemannicPhonetics';
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createSuggestion, listPendingSuggestions, publicEntry } from '$lib/server/db';
import { checkRateLimit, resolveClientIp } from '$lib/server/rateLimit';
import { checkForSensitiveData } from '$lib/shared/pii';

export const GET: RequestHandler = async ({ locals }) => {
	// Never expose unmoderated suggestions publicly (privacy protection)
	if (!locals.user?.isModerator) {
		return json({ error: 'Anmeldung als Moderator erforderlich.' }, { status: 401 });
	}
	const suggestions = await listPendingSuggestions(100);
	return json({ suggestions });
};

export const POST: RequestHandler = async (event) => {
	const { request } = event;
	const rl = checkRateLimit(`suggestions:${resolveClientIp(event)}`, 30, 60_000);
	if (!rl.allowed) {
		return json(
			{ error: 'Zu viele Vorschläge in kurzer Zeit. Bitte kurz warten.' },
			{ status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
		);
	}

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
	const rawNotes = typeof body.notes === 'string' ? body.notes.trim().replace(/^\[Variante\]/i, '') : '';
	const notes = rawKind === 'variant' ? (rawNotes ? `[Variante] ${rawNotes}` : '[Variante]') : rawNotes;
	const authorName = typeof body.authorName === 'string' ? body.authorName.trim() : 'Anonym';
	const entryId = typeof body.entryId === 'number' ? body.entryId : null;

	if (body.licenseAccepted !== true) return json({ error: 'Bitte CC BY-SA 4.0 bestätigen.' }, { status: 400 });
	if (rawKind === 'variant' && !entryId)
		return json({ error: 'Für Varianten braucht es einen Eintrag.' }, { status: 400 });
	if (!sourceText || !proposedTranslation) {
		return json({ error: 'Bitte Ausgangstext und Vorschlag eingeben.' }, { status: 400 });
	}

	const pii = checkForSensitiveData(sourceText, proposedTranslation, notes, authorName);
	if (!pii.ok) {
		return json(
			{
				error: `Datenschutz: ${pii.reasons.join(' · ')}. Bitte ohne persönliche Daten.`
			},
			{ status: 400 }
		);
	}

	if (entryId !== null) {
		if (!Number.isSafeInteger(entryId) || entryId <= 0)
			return json({ error: 'Ungültige Zuordnung.' }, { status: 400 });
		const entry = await publicEntry(entryId);
		if (
			!entry ||
			!sourceForms(entry, direction).some((v) => normalizeLookupText(v) === normalizeLookupText(sourceText))
		)
			return json({ error: 'Dieser Eintrag hat sich geändert. Bitte neu laden.' }, { status: 409 });
		const existing = direction === 'de-to-bs' ? forms(entry, dialectStyle) : [entry.de];
		if (existing.includes(proposedTranslation))
			return json({ error: 'Diese Form ist schon vorhanden.' }, { status: 400 });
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
