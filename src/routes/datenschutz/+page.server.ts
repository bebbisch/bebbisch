import { isLocalOnnxConfigured, isLlmConfigured } from '$lib/server/translator';
import { isDirectCommunityReviewEnabled } from '$lib/server/db';
export function load() {
	const local = isLocalOnnxConfigured();
	return { local, external: !local && isLlmConfigured(), direct: isDirectCommunityReviewEnabled() };
}
