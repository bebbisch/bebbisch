import { fail } from '@sveltejs/kit';
import { identity, progress, submitPair } from '$lib/server/sentences';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, setHeaders }) => {
	setHeaders({ 'cache-control': 'private, no-store' });
	return { ...(await progress()), moderator: !!locals.user?.isModerator };
};

export const actions: Actions = {
	default: async ({ request, locals, cookies, url }) => {
		const body = await request.formData();
		const read = (field: string) =>
			String(body.get(field) ?? '')
				.trim()
				.normalize('NFC');
		const draft = {
			task: read('task'),
			de: read('de'),
			modern: read('modern'),
			traditional: read('traditional')
		};
		if (read('license') !== 'yes' || read('training') !== 'yes')
			return fail(400, { error: 'Bitte bestätige die Lizenz und die Nutzung für das Training.', draft });
		const error = await submitPair(draft, identity(cookies, locals.user, url.protocol === 'https:'));
		if (error) return fail(400, { error, draft });
		return { done: draft.task };
	}
};
