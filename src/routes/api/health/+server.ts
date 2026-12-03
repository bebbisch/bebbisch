import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isOidcConfigured } from '$lib/server/auth';
import { pingDatabase } from '$lib/server/db';
import { isLlmConfigured } from '$lib/server/translator';

export const GET: RequestHandler = async () => {
	const dbStatus = await pingDatabase();
	const ok = dbStatus !== 'error';

	return json(
		{
			ok,
			service: 'bebbisch',
			version: '0.3.1',
			database: dbStatus,
			llmConfigured: isLlmConfigured(),
			llmModel: isLlmConfigured() ? (process.env.LLM_MODEL?.trim() || 'default') : null,
			oidcConfigured: isOidcConfigured(),
			timestamp: new Date().toISOString()
		},
		{ status: ok ? 200 : 503 }
	);
};
