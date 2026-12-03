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
	const rawLimit = Number(url.searchParams.get('limit') ?? 40);
	const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), 100) : 40;
	const rawOffset = Number(url.searchParams.get('offset') ?? 0);
	const offset = Number.isFinite(rawOffset) ? Math.max(Math.trunc(rawOffset), 0) : 0;

	const [rows, counts] = await Promise.all([
		listEntries(q, limit + 1, typeFilter, offset),
		countPublicEntries()
	]);
	const hasMore = rows.length > limit;
	const entries = hasMore ? rows.slice(0, limit) : rows;
	return json({ entries, counts, hasMore });
};

export const POST: RequestHandler = async ({ request, locals }) => {
	let body: Record<string, unknown>;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Ungültige Anfrage.' }, { status: 400 });
	}

	const de = typeof body.de === 'string' ? body.de.trim() : '';
	const rawModern = typeof body.bsModern === 'string' ? body.bsModern.trim() : '';
	const rawTraditional = typeof body.bsTraditional === 'string' ? body.bsTraditional.trim() : '';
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
	const variantsModern = Array.isArray(body.variantsModern)
		? body.variantsModern
				.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
				.map((v) => v.trim())
				.slice(0, 8)
		: [];
	const variantsTraditional = Array.isArray(body.variantsTraditional)
		? body.variantsTraditional
				.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
				.map((v) => v.trim())
				.slice(0, 8)
		: [];

	if (!licenseAccepted) {
		return json(
			{ error: 'Bitte bestätige die CC BY-SA 4.0 Freigabe.' },
			{ status: 400 }
		);
	}
	if (!de || (!rawModern && !rawTraditional)) {
		return json(
			{ error: 'Bitte Hochdeutsch und mindestens eine Basler Form angeben.' },
			{ status: 400 }
		);
	}

	const bsModern = rawModern || rawTraditional;
	const bsTraditional = rawTraditional || rawModern;

	const pii = checkForSensitiveData(
		de,
		bsModern,
		bsTraditional,
		notes,
		...variantsModern,
		...variantsTraditional
	);
	if (!pii.ok) {
		return json(
			{
				error: `Datenschutz: ${pii.reasons.join(' · ')}. Bitte ohne persönliche Daten.`
			},
			{ status: 400 }
		);
	}

	const entry = await createEntry({
		de,
		bsModern,
		bsTraditional,
		variantsModern,
		variantsTraditional,
		entryType,
		grammarTags,
		notes,
		authorName,
		status: locals.user?.isModerator ? 'community' : undefined
	});

	return json({ entry, pending: entry.status === 'pending' }, { status: 201 });
};
