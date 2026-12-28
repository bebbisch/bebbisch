import { checkForSensitiveData } from '$lib/shared/pii';
import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getOidcProviderName, isOidcConfigured } from '$lib/server/auth';
import {
	approveSuggestionToEntry,
	countPublicEntries,
	deleteEntry,
	deleteSuggestion,
	isDirectCommunityReviewEnabled,
	listPendingEntries,
	listPendingSuggestions,
	updateEntryModeration
} from '$lib/server/db';
import { appendEntryToGoldenEval } from '$lib/server/evalSync';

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

	const [pendingSuggestions, pendingEntries, counts] = await Promise.all([
		listPendingSuggestions(100),
		listPendingEntries(100),
		countPublicEntries()
	]);

	return {
		user,
		oidcConfigured,
		providerName,
		authError,
		directReviewEnabled: isDirectCommunityReviewEnabled(),
		pendingSuggestions,
		pendingEntries,
		publicCount: counts.total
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
		const includeInEval = form.has('includeInEval') && !form.has('trainingApproved');

		if (
			!Number.isInteger(id) ||
			!de ||
			(!bsModern && !bsTraditional) ||
			!checkForSensitiveData(de, bsModern, bsTraditional, notes, String(form.get('sense') ?? '')).ok
		) {
			return fail(400, {
				error: 'Bitte Deutsch und mindestens eine Basler Form ohne persönliche Daten angeben.'
			});
		}

		const created = await approveSuggestionToEntry(id, {
			de,
			bsModern,
			bsTraditional,
			notes,
			trainingApproved: form.has('trainingApproved'),
			sense: String(form.get('sense') ?? '').trim(),
			targetStatus
		});

		if (!created) return fail(409, { error: 'Zuordnung oder Prüfstatus hat sich geändert.' });
		if (created.status === 'verified' && targetStatus === 'verified' && includeInEval) {
			const evalRes = await appendEntryToGoldenEval(created);
			if (evalRes.synced) {
				return {
					success: true,
					message: 'Vorschlag verifiziert & in die Testsatz-Sammlung übernommen.'
				};
			}
		}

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
		const includeInEval = form.has('includeInEval') && !form.has('trainingApproved');

		if (
			!Number.isInteger(id) ||
			!de ||
			(!bsModern && !bsTraditional) ||
			!checkForSensitiveData(de, bsModern, bsTraditional, notes, String(form.get('sense') ?? '')).ok
		) {
			return fail(400, { error: 'Bitte alle Pflichtfelder ausfüllen.' });
		}

		const reviewedStyles = form.getAll('reviewedStyle').map(String);
		if (status === 'verified' && !reviewedStyles.length)
			return fail(400, { error: 'Bitte die geprüften Formen markieren.' });
		const updated = await updateEntryModeration(id, {
			reviewedStyles,
			de,
			bsModern,
			bsTraditional,
			notes,
			trainingApproved: form.has('trainingApproved'),
			sense: String(form.get('sense') ?? '').trim(),
			status,
			clearFlags: true
		});

		if (!updated) return fail(409, { error: 'Eintrag nicht mehr vorhanden.' });
		if (updated && updated.status === 'verified' && includeInEval) {
			const evalRes = await appendEntryToGoldenEval(updated);
			if (evalRes.synced) {
				return {
					success: true,
					message: 'Eintrag verifiziert & in die Testsatz-Sammlung übernommen.'
				};
			}
		}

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
