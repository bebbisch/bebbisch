import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { pingDatabase } from '$lib/server/db';
import { isLlmConfigured } from '$lib/server/translator';

export const GET: RequestHandler = async () => {
	const dbStatus = await pingDatabase();
	const ok = dbStatus !== 'error';

	return json(
		{
			ok,
			service: 'bebbisch',
			version: '0.1.0',
			database: dbStatus,
			llmConfigured: isLlmConfigured(),
			timestamp: new Date().toISOString()
		},
		{ status: ok ? 200 : 503 }
	);
};
