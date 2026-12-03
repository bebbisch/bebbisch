import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { countPublicEntries, createEntry, listEntries, type EntryType } from '$lib/server/db';
import { checkForSensitiveData } from '$lib/shared/pii';

export const GET: RequestHandler = async ({ url }) => {
	const q = url.searchParams.get('q') ?? undefined;
	const rawType = url.searchParams.get('type') ?? 'all';
	const typeFilter =
		rawType === 'phrase' || rawType === 'word' || rawType === 'idiom' || rawType === 'lexicon'
			? rawType
			: 'all';
	const [entries, counts] = await Promise.all([
		listEntries(q, 100, typeFilter),
		countPublicEntries()
	]);
	return json({ entries, counts });
};

export const POST: RequestHandler = async ({ request, locals }) => {
	let body: Record<string, unknown>;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Ungültiges JSON.' }, { status: 400 });
	}

	const de = typeof body.de === 'string' ? body.de.trim() : '';
	const bsModern = typeof body.bsModern === 'string' ? body.bsModern.trim() : '';
	const bsTraditional = typeof body.bsTraditional === 'string' ? body.bsTraditional.trim() : '';
	const notes = typeof body.notes === 'string' ? body.notes.trim() : '';
	const authorName = typeof body.authorName === 'string' ? body.authorName.trim() : 'Community';
	const rawEntryType = typeof body.entryType === 'string' ? body.entryType : undefined;
	const entryType: EntryType | undefined =
		rawEntryType === 'phrase' || rawEntryType === 'word' || rawEntryType === 'idiom'
			? rawEntryType
			: undefined;
	const licenseAccepted = body.licenseAccepted === true;
	const grammarTags = Array.isArray(body.grammarTags)
		? body.grammarTags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
		: [];

	if (!licenseAccepted) {
		return json(
			{ error: 'Bitte bestätige, dass der Beitrag eigenständig verfasst ist (CC BY-SA 4.0).' },
			{ status: 400 }
		);
	}
	if (!de || !bsModern || !bsTraditional) {
		return json(
			{ error: 'Bitte fülle Hochdeutsch, modernes Baslerdütsch und traditionelles Baseldytsch aus.' },
			{ status: 400 }
		);
	}

	const pii = checkForSensitiveData(de, bsModern, bsTraditional, notes);
	if (!pii.ok) {
		return json(
			{
				error: `Datenschutz-Schutz: ${pii.reasons.join(' · ')}. Bitte entferne persönliche Daten vor dem Einreichen.`
			},
			{ status: 400 }
		);
	}

	const entry = await createEntry({
		de,
		bsModern,
		bsTraditional,
		entryType,
		grammarTags,
		notes,
		authorName,
		status: locals.user?.isModerator ? 'community' : undefined
	});

	return json({ entry, pending: entry.status === 'pending' }, { status: 201 });
};
