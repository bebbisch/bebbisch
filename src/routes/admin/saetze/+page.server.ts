import { fail, redirect } from '@sveltejs/kit';
import { identity, queue, decide } from '$lib/server/sentences';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, cookies, url, setHeaders }) => {
	if (!locals.user?.isModerator) redirect(303, '/admin');
	setHeaders({ 'cache-control': 'private, no-store' });
	return { rows: await queue(identity(cookies, locals.user, url.protocol === 'https:')) };
};

export const actions: Actions = {
	default: async ({ request, locals, cookies, url }) => {
		if (!locals.user?.isModerator) return fail(403, { error: 'Nur für die Moderation.' });
		const body = await request.formData();
		const action = String(body.get('action'));
		if (['release', 'withdraw', 'discard', 'ok'].includes(action) && body.get('confirmed') !== 'yes')
			return fail(400, { error: 'Bitte bestätige die Entscheidung.' });
		const ok = await decide(
			Number(body.get('id')),
			identity(cookies, locals.user, url.protocol === 'https:'),
			action
		);
		if (!ok)
			return fail(409, {
				error: 'Der Prüfstatus hat sich geändert oder du kannst diesen Satz nicht prüfen.'
			});
		return { success: true };
	}
};
