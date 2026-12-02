import type { PageServerLoad } from './$types';
import { listEntries, pingDatabase } from '$lib/server/db';
import { isLlmConfigured } from '$lib/server/translator';

export const load: PageServerLoad = async () => {
	const [entries, dbStatus] = await Promise.all([listEntries(undefined, 50), pingDatabase()]);

	return {
		entries,
		dbStatus,
		llmConfigured: isLlmConfigured()
	};
};
