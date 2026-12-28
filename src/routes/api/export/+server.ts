import type { RequestHandler } from './$types';
import { listEntries } from '$lib/server/db';
import { toGoldenEvalRecord } from '$lib/server/evalSync';

export const GET: RequestHandler = async ({ url }) => {
	const format = url.searchParams.get('format') ?? 'jsonl';
	const statusParam = url.searchParams.get('status') === 'verified' ? 'verified' : 'all-public';
	const onlyParam = url.searchParams.get('only') ?? '';

	let entries = await listEntries(undefined, 2147483647, 'all', 0, statusParam);
	if (onlyParam === 'ki-korrektur') {
		entries = entries.filter((e) => e.grammarTags.includes('ki-korrektur'));
	}

	if (format === 'eval-jsonl') {
		const evalLines = entries
			.filter((e) => e.status === 'verified' && !e.trainingApproved)
			.map((e) => JSON.stringify(toGoldenEvalRecord(e)))
			.join('\n');
		return new Response(evalLines ? `${evalLines}\n` : '', {
			headers: {
				'Content-Type': 'application/x-ndjson; charset=utf-8',
				'Content-Disposition': 'attachment; filename="bebbisch-de-bs-eval.jsonl"'
			}
		});
	}

	const payload = entries.map((e) => ({
		schema_version: 2,
		id: e.slug,
		status: e.status,
		form_reviews: e.reviews,
		training_approved: e.trainingApproved,
		model_version: e.modelVersion || null,
		sense: e.sense,
		style_origin: e.grammarTags.includes('unclassified')
			? ['unclassified']
			: e.grammarTags.filter((t) => t.endsWith('-native') || t === 'model-assisted'),
		author: e.authorName,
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
