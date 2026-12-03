import type { PageServerLoad } from './$types';
import { countPublicEntries, listEntries, pingDatabase } from '$lib/server/db';
import { isLlmConfigured } from '$lib/server/translator';

export const load: PageServerLoad = async () => {
	const PAGE_SIZE = 40;
	const [rows, counts, dbStatus] = await Promise.all([
		listEntries(undefined, PAGE_SIZE + 1, 'all', 0),
		countPublicEntries(),
		pingDatabase()
	]);

	const hasMore = rows.length > PAGE_SIZE;
	const entries = hasMore ? rows.slice(0, PAGE_SIZE) : rows;

	return {
		entries,
		hasMore,
		counts,
		dbStatus,
		llmConfigured: isLlmConfigured()
	};
};
