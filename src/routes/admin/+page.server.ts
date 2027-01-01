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
		const includeInEval = form.has('includeInEval');
		const trainingApproved = form.has('trainingApproved') && !includeInEval;
		const sense = String(form.get('sense') ?? '').trim();

		if (
			!Number.isInteger(id) ||
			!de ||
			(!bsModern && !bsTraditional) ||
			!checkForSensitiveData(de, bsModern, bsTraditional, notes, sense).ok
		) {
			return fail(400, {
				error: 'Bitte Hochdeutsch und mindestens eine Basler Form (ohne persönliche Daten) angeben.'
			});
		}

		const created = await approveSuggestionToEntry(id, {
			de,
			bsModern,
			bsTraditional,
			notes,
			trainingApproved,
			sense,
			targetStatus
		});

		if (!created) return fail(409, { error: 'Zuordnung oder Prüfstatus hat sich geändert.' });
		if (created.status === 'verified' && targetStatus === 'verified' && includeInEval) {
			const evalRes = await appendEntryToGoldenEval(created);
			if (evalRes.synced) {
				return {
					success: true,
					message: 'Vorschlag verifiziert & als Testsatz gespeichert.'
				};
			}
		}

		return {
			success: true,
			message:
				targetStatus === 'verified'
					? 'Vorschlag direkt verifiziert.'
					: 'Vorschlag für die Community-Abstimmung freigegeben.'
		};
	},

	deleteSuggestion: async ({ request, locals }) => {
		if (!locals.user?.isModerator) return fail(401, { error: 'Nicht angemeldet.' });
		const form = await request.formData();
		const id = Number(form.get('id'));
		if (!Number.isInteger(id)) return fail(400, { error: 'Ungültige ID.' });

		await deleteSuggestion(id);
		return { success: true, message: 'Vorschlag gelöscht.' };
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
		const includeInEval = form.has('includeInEval');
		const trainingApproved = form.has('trainingApproved') && !includeInEval;
		const sense = String(form.get('sense') ?? '').trim();

		if (
			!Number.isInteger(id) ||
			!de ||
			(!bsModern && !bsTraditional) ||
			!checkForSensitiveData(de, bsModern, bsTraditional, notes, sense).ok
		) {
			return fail(400, {
				error: 'Bitte Hochdeutsch und mindestens eine Basler Form (ohne persönliche Daten) angeben.'
			});
		}

		const rawStyles = form.getAll('reviewedStyle').map(String);
		const reviewedStyles = form.has('_styleControls') ? rawStyles : ['modern', 'traditional'];
		if (status === 'verified' && !reviewedStyles.length) {
			return fail(400, {
				error: 'Bitte unter «Erweiterte Optionen» mindestens eine geprüfte Form ausgewählt lassen.'
			});
		}

		const updated = await updateEntryModeration(id, {
			reviewedStyles,
			de,
			bsModern,
			bsTraditional,
			notes,
			trainingApproved,
			sense,
			status,
			clearFlags: true
		});

		if (!updated) return fail(409, { error: 'Eintrag nicht mehr vorhanden.' });
		if (updated && updated.status === 'verified' && includeInEval) {
			const evalRes = await appendEntryToGoldenEval(updated);
			if (evalRes.synced) {
				return {
					success: true,
					message: 'Eintrag verifiziert & als Testsatz gespeichert.'
				};
			}
		}

		return {
			success: true,
			message:
				status === 'verified'
					? 'Eintrag verifiziert.'
					: 'Eintrag für die Community-Abstimmung freigegeben.'
		};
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
