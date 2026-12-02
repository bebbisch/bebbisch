import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getOidcProviderName, isOidcConfigured } from '$lib/server/auth';
import {
	approveSuggestionToEntry,
	deleteEntry,
	deleteSuggestion,
	isDirectCommunityReviewEnabled,
	listEntries,
	listPendingEntries,
	listPendingSuggestions,
	updateEntryModeration
} from '$lib/server/db';

export const load: PageServerLoad = async ({ locals, url }) => {
	const user = locals.user;
	const oidcConfigured = isOidcConfigured();
	const providerName = getOidcProviderName();
	const authError = url.searchParams.get('error');

	if (!user?.isModerator) {
		return {
			user,
			oidcConfigured,
			providerName,
			authError,
			directReviewEnabled: isDirectCommunityReviewEnabled(),
			pendingSuggestions: [],
			pendingEntries: [],
			publicCount: 0
		};
	}

	const [pendingSuggestions, pendingEntries, publicEntries] = await Promise.all([
		listPendingSuggestions(100),
		listPendingEntries(100),
		listEntries(undefined, 500)
	]);

	return {
		user,
		oidcConfigured,
		providerName,
		authError,
		directReviewEnabled: isDirectCommunityReviewEnabled(),
		pendingSuggestions,
		pendingEntries,
		publicCount: publicEntries.length
	};
};

export const actions: Actions = {
	approveSuggestion: async ({ request, locals }) => {
		if (!locals.user?.isModerator) return fail(401, { error: 'Nicht angemeldet.' });

		const form = await request.formData();
		const id = Number(form.get('id'));
		const de = String(form.get('de') ?? '').trim();
		const bsModern = String(form.get('bsModern') ?? '').trim();
		const bsTraditional = String(form.get('bsTraditional') ?? '').trim();
		const notes = String(form.get('notes') ?? '').trim();
		const targetStatus = form.get('targetStatus') === 'verified' ? 'verified' : 'community';

		if (!Number.isInteger(id) || !de || !bsModern || !bsTraditional) {
			return fail(400, {
				error: 'Bitte Hochdeutsch, modernes Baslerdütsch und traditionelles Baseldytsch ausfüllen.'
			});
		}

		await approveSuggestionToEntry(id, { de, bsModern, bsTraditional, notes, targetStatus });
		return { success: true, message: 'Vorschlag ins Glossar übernommen.' };
	},

	deleteSuggestion: async ({ request, locals }) => {
		if (!locals.user?.isModerator) return fail(401, { error: 'Nicht angemeldet.' });
		const form = await request.formData();
		const id = Number(form.get('id'));
		if (!Number.isInteger(id)) return fail(400, { error: 'Ungültige ID.' });

		await deleteSuggestion(id);
		return { success: true, message: 'Vorschlag dauerhaft gelöscht.' };
	},

	moderateEntry: async ({ request, locals }) => {
		if (!locals.user?.isModerator) return fail(401, { error: 'Nicht angemeldet.' });
		const form = await request.formData();
		const id = Number(form.get('id'));
		const de = String(form.get('de') ?? '').trim();
		const bsModern = String(form.get('bsModern') ?? '').trim();
		const bsTraditional = String(form.get('bsTraditional') ?? '').trim();
		const notes = String(form.get('notes') ?? '').trim();
		const status = form.get('status') === 'verified' ? 'verified' : 'community';

		if (!Number.isInteger(id) || !de || !bsModern || !bsTraditional) {
			return fail(400, { error: 'Bitte alle Pflichtfelder ausfüllen.' });
		}

		await updateEntryModeration(id, {
			de,
			bsModern,
			bsTraditional,
			notes,
			status,
			clearFlags: true
		});
		return { success: true, message: 'Eintrag freigegeben.' };
	},

	deleteEntry: async ({ request, locals }) => {
		if (!locals.user?.isModerator) return fail(401, { error: 'Nicht angemeldet.' });
		const form = await request.formData();
		const id = Number(form.get('id'));
		if (!Number.isInteger(id)) return fail(400, { error: 'Ungültige ID.' });

		await deleteEntry(id);
		return { success: true, message: 'Eintrag dauerhaft gelöscht.' };
	}
};
