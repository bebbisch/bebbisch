import { json } from '@sveltejs/kit';
import { createHash } from 'node:crypto';
import { listEntries, SEED_VERSION } from '$lib/server/db';
import type { RequestHandler } from './$types';
export const GET: RequestHandler = async ({ request }) => {
	const rows = await listEntries(undefined, 2147483647);
	const entries = rows.map(
		({ authorName, createdAt, flags, trainingApproved, modelVersion, ...fields }) => fields
	);
	const version =
		SEED_VERSION + '-' + createHash('sha256').update(JSON.stringify(entries)).digest('hex').slice(0, 12);
	const headers = { 'cache-control': 'no-cache', etag: '"' + version + '"' };
	if (request.headers.get('if-none-match') === headers.etag)
		return new Response(null, { status: 304, headers });
	return json({ version, entries }, { headers });
};
