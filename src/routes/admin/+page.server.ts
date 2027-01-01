import { checkForSensitiveData } from '$lib/shared/pii';
import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getOidcProviderName, isOidcConfigured } from '$lib/server/auth';
import {
	approveSuggestionToEntry,
	countPublicEntries,
	deleteEntry,
	deleteSuggestion,
	getEntriesByIds,
	isDirectCommunityReviewEnabled,
	listPendingEntries,
	listPendingSuggestions,
	searchEntriesForModeration,
	updateEntryModeration,
	type EntryType
} from '$lib/server/db';
import { appendEntryToGoldenEval } from '$lib/server/evalSync';
import { getTrainingReadiness, markTrainingCompleted } from '$lib/server/trainingReadiness';

function parseCommaVariants(raw: FormDataEntryValue | null): string[] {
	if (typeof raw !== 'string') return [];
	return raw
		.split(',')
		.map((s) => s.trim())
		.filter(Boolean)
		.slice(0, 12);
}

export const load: PageServerLoad = async ({ locals, url }) => {
	const user = locals.user;
	const oidcConfigured = isOidcConfigured();
	const providerName = getOidcProviderName();
	const authError = url.searchParams.get('error');
	const searchQuery = (url.searchParams.get('q') ?? '').trim();
	const rawEditId = Number(url.searchParams.get('edit') ?? 0);
	const editId = Number.isInteger(rawEditId) && rawEditId > 0 ? rawEditId : undefined;
	const onlySuspicious = url.searchParams.get('artifacts') === '1';

	if (!user?.isModerator) {
		return {
			user,
			oidcConfigured,
			providerName,
			authError,
			directReviewEnabled: isDirectCommunityReviewEnabled(),
			pendingSuggestions: [],
			linkedEntries: {} as Record<number, Awaited<ReturnType<typeof listPendingEntries>>[number]>,
			pendingEntries: [],
			searchedEntries: [],
			suspiciousCount: 0,
			searchQuery: '',
			onlySuspicious: false,
			editId: null,
			trainingReadiness: null,
			publicCount: 0
		};
	}

	const [pendingSuggestions, pendingEntries, counts, searchRes, trainingReadiness] = await Promise.all([
		listPendingSuggestions(100),
		listPendingEntries(100),
		countPublicEntries(),
		searchEntriesForModeration({
			query: searchQuery,
			editId,
			onlySuspicious,
			limit: 30
		}),
		getTrainingReadiness()
	]);

	const linkedIds = pendingSuggestions
		.map((s) => s.entryId)
		.filter((id): id is number => typeof id === 'number' && id > 0);
	const linkedMap = await getEntriesByIds(linkedIds);
	const linkedEntries: Record<number, Awaited<ReturnType<typeof listPendingEntries>>[number]> =
		Object.fromEntries(linkedMap.entries());

	return {
		user,
		oidcConfigured,
		providerName,
		authError,
		directReviewEnabled: isDirectCommunityReviewEnabled(),
		pendingSuggestions,
		linkedEntries,
		pendingEntries,
		searchedEntries: searchRes.entries,
		suspiciousCount: searchRes.suspiciousCount,
		searchQuery,
		onlySuspicious,
		editId: editId ?? null,
		trainingReadiness,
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
				error: 'Bitte Hochdeutsch und mindestens eine Basler Form (ohne persönliche Daten, max. 240 Zeichen) angeben.'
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
		const rawEntryType = String(form.get('entryType') ?? '').trim();
		const entryType: EntryType | undefined =
			rawEntryType === 'word' || rawEntryType === 'phrase' || rawEntryType === 'idiom'
				? rawEntryType
				: undefined;

		const hasVariantControls = form.has('_variantControls');
		const variantsModern = hasVariantControls ? parseCommaVariants(form.get('variantsModern')) : undefined;
		const variantsTraditional = hasVariantControls
			? parseCommaVariants(form.get('variantsTraditional'))
			: undefined;

		if ((!bsModern && variantsModern?.length) || (!bsTraditional && variantsTraditional?.length)) {
			return fail(400, {
				error: 'Für Varianten muss auch die jeweilige Hauptform ausgefüllt sein (oder Varianten leeren).'
			});
		}

		if (
			!Number.isInteger(id) ||
			!de ||
			(!bsModern && !bsTraditional) ||
			!checkForSensitiveData(
				de,
				bsModern,
				bsTraditional,
				notes,
				sense,
				...(variantsModern ?? []),
				...(variantsTraditional ?? [])
			).ok
		) {
			return fail(400, {
				error: 'Bitte Hochdeutsch und mindestens eine Basler Form (ohne persönliche Daten, max. 240 Zeichen) angeben.'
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
			entryType,
			variantsModern,
			variantsTraditional,
			status,
			clearFlags: true
		});

		if (!updated) return fail(409, { error: 'Eintrag nicht mehr vorhanden.' });
		if (updated && updated.status === 'verified' && includeInEval) {
			const evalRes = await appendEntryToGoldenEval(updated);
			if (evalRes.synced) {
				return {
					success: true,
					message: `Eintrag #${updated.id} («${updated.de}») gespeichert & als Testsatz hinterlegt.`
				};
			}
		}

		return {
			success: true,
			message:
				updated.status === 'verified'
					? `Eintrag #${updated.id} («${updated.de}») aktualisiert & verifiziert.`
					: `Eintrag #${updated.id} («${updated.de}») aktualisiert (Community-Abstimmung).`
		};
	},

	deleteEntry: async ({ request, locals }) => {
		if (!locals.user?.isModerator) return fail(401, { error: 'Nicht angemeldet.' });
		const form = await request.formData();
		const id = Number(form.get('id'));
		if (!Number.isInteger(id)) return fail(400, { error: 'Ungültige ID.' });

		await deleteEntry(id);
		return { success: true, message: `Eintrag #${id} dauerhaft gelöscht.` };
	},

	markModelTrained: async ({ request, locals }) => {
		if (!locals.user?.isModerator) return fail(401, { error: 'Nicht angemeldet.' });
		const form = await request.formData();
		const label = String(form.get('modelLabel') ?? '').trim();
		await markTrainingCompleted(label);
		return {
			success: true,
			message: label
				? `Trainings-Stand für «${label}» gespeichert – Indikator zählt ab jetzt neue Beiträge.`
				: 'Trainings-Stand gespeichert – Indikator zählt ab jetzt neue Beiträge.'
		};
	}
};
