import type { PageServerLoad } from './$types';
import { countPublicEntries, listEntries, pingDatabase } from '$lib/server/db';
import { isLlmConfigured } from '$lib/server/translator';

export const load: PageServerLoad = async () => {
	const [entries, counts, dbStatus] = await Promise.all([
		listEntries(undefined, 60),
		countPublicEntries(),
		pingDatabase()
	]);

	return {
		entries,
		counts,
		dbStatus,
		llmConfigured: isLlmConfigured()
	};
};
