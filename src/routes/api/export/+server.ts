import type { RequestHandler } from './$types';
import { listEntries } from '$lib/server/db';

export const GET: RequestHandler = async ({ url }) => {
	const format = url.searchParams.get('format') ?? 'jsonl';
	const entries = await listEntries(undefined, 10000);

	const payload = entries.map((e) => ({
		id: e.slug,
		entry_type: e.entryType,
		de: e.de,
		bs_modern: e.bsModern,
		bs_traditional: e.bsTraditional,
		variants: {
			bs_modern: e.variantsModern,
			bs_traditional: e.variantsTraditional
		},
		grammar_tags: e.grammarTags,
		notes: e.notes,
		source_name: e.sourceName,
		source_url: e.sourceUrl || undefined,
		source_license: e.sourceLicense,
		score: e.upvotes - e.downvotes,
		license: 'CC-BY-SA-4.0'
	}));

	if (format === 'json') {
		return new Response(JSON.stringify(payload, null, 2), {
			headers: {
				'Content-Type': 'application/json; charset=utf-8',
				'Content-Disposition': 'attachment; filename="bebbisch-dataset.json"'
			}
		});
	}

	const jsonl = payload.map((row) => JSON.stringify(row)).join('\n') + '\n';
	return new Response(jsonl, {
		headers: {
			'Content-Type': 'application/x-ndjson; charset=utf-8',
			'Content-Disposition': 'attachment; filename="bebbisch-dataset.jsonl"'
		}
	});
};
