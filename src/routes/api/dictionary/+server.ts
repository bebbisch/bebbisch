import { getPublicDictionarySnapshot } from '$lib/server/db';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ request }) => {
	const snapshot = await getPublicDictionarySnapshot();
	const headers = {
		'cache-control': 'no-cache',
		etag: snapshot.etag
	};
	if (request.headers.get('if-none-match') === snapshot.etag) {
		return new Response(null, { status: 304, headers });
	}
	return new Response(snapshot.payloadJson, {
		headers: {
			...headers,
			'content-type': 'application/json; charset=utf-8'
		}
	});
};
