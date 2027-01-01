import type { PageServerLoad } from './$types';
import { countPublicEntries, listEntries, pingDatabase } from '$lib/server/db';
import { getLocalOnnxConfig, isLlmConfigured, isLocalOnnxConfigured } from '$lib/server/translator';

export const load: PageServerLoad = async ({ locals }) => {
	const PAGE_SIZE = 40;
	const [rows, counts, dbStatus] = await Promise.all([
		listEntries(undefined, PAGE_SIZE + 1, 'all', 0),
		countPublicEntries(),
		pingDatabase()
	]);

	const hasMore = rows.length > PAGE_SIZE;
	const entries = hasMore ? rows.slice(0, PAGE_SIZE) : rows;
	const localOnnx = getLocalOnnxConfig();

	// Browser model can be overridden independently via BROWSER_ONNX_MODEL or inherit a Hugging Face LOCAL_ONNX_MODEL
	const browserModelId =
		process.env.BROWSER_ONNX_MODEL?.trim() ||
		(localOnnx.enabled && !localOnnx.isLocalPath ? localOnnx.modelId : null) ||
		undefined;
	const browserModelArch =
		process.env.BROWSER_ONNX_ARCH?.trim() ||
		(browserModelId && localOnnx.modelId === browserModelId ? (localOnnx.arch ?? undefined) : undefined);

	return {
		entries,
		hasMore,
		counts,
		dbStatus,
		isModerator: Boolean(locals.user?.isModerator),
		localOnnxConfigured: isLocalOnnxConfigured(),
		externalApi: isLlmConfigured() && !isLocalOnnxConfigured(),
		llmConfigured: isLlmConfigured() || isLocalOnnxConfigured(),
		browserModelId,
		browserRevision:
			process.env.BROWSER_ONNX_REVISION ||
			(localOnnx.modelId === browserModelId ? process.env.LOCAL_ONNX_REVISION : undefined),
		browserModelArch
	};
};
