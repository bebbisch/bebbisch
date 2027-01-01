import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { countPublicEntries, createEntry, listEntries, type EntryType } from '$lib/server/db';
import { checkRateLimit, resolveClientIp } from '$lib/server/rateLimit';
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

export const POST: RequestHandler = async (event) => {
	const { request, locals } = event;
	const rl = checkRateLimit(`entries:${resolveClientIp(event)}`, 30, 60_000);
	if (!rl.allowed) {
		return json(
			{ error: 'Zu viele Beiträge in kurzer Zeit. Bitte kurz warten.' },
			{ status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
		);
	}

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
		rawEntryType === 'phrase' || rawEntryType === 'word' || rawEntryType === 'idiom' ? rawEntryType : undefined;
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
		return json({ error: 'Bitte bestätige die CC BY-SA 4.0 Freigabe.' }, { status: 400 });
	}
	if (!de || (!rawModern && !rawTraditional)) {
		return json({ error: 'Bitte Hochdeutsch und mindestens eine Basler Form angeben.' }, { status: 400 });
	}

	const same = body.sameStyle === true;
	if (
		(rawModern === rawTraditional && !same) ||
		(same && rawModern && rawTraditional && rawModern !== rawTraditional)
	)
		return json({ error: 'Gleiche Formen bitte ausdrücklich bestätigen.' }, { status: 400 });
	const bsModern = rawModern || (same ? rawTraditional : '');
	const bsTraditional = rawTraditional || (same ? rawModern : '');
	if ((!bsModern && variantsModern.length) || (!bsTraditional && variantsTraditional.length))
		return json({ error: 'Für Varianten braucht es eine Hauptform.' }, { status: 400 });
	const sense = typeof body.sense === 'string' ? body.sense.trim() : '';
	const modelVersion = typeof body.modelVersion === 'string' ? body.modelVersion.trim().slice(0, 160) : '';
	if (
		[
			de,
			bsModern,
			bsTraditional,
			notes,
			authorName,
			sense,
			...grammarTags,
			...variantsModern,
			...variantsTraditional
		].some((v) => v.length > 240)
	)
		return json({ error: 'Maximal 240 Zeichen pro Feld.' }, { status: 400 });

	const pii = checkForSensitiveData(
		de,
		bsModern,
		bsTraditional,
		notes,
		...variantsModern,
		...variantsTraditional,
		...grammarTags,
		authorName,
		sense,
		modelVersion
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
		sense,
		modelVersion,
		grammarTags: [
			...grammarTags.filter((t) => !/(?:native|verified|approved|editorial)/i.test(t.trim())).slice(0, 12),
			modelVersion
				? 'model-assisted'
				: bsModern && bsTraditional
					? 'beide-native'
					: bsModern
						? 'modern-native'
						: 'trad-native'
		],
		notes,
		authorName,
		status: locals.user?.isModerator ? 'community' : undefined
	});

	return json({ entry, pending: entry.status === 'pending' }, { status: 201 });
};
