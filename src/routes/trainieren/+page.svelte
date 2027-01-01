<script lang="ts">
	import { onDestroy, onMount, tick } from 'svelte';
	import type { PageData } from './$types';
	import { checkDialectOutput, type DialectStyle } from '$lib/shared/dialectCheck';
	import { checkForSensitiveData } from '$lib/shared/pii';
	import {
		countOppositeStylePrompts,
		filterDeckPrompts,
		promptMatchesStyleChoice,
		resolveCardStyle
	} from '$lib/shared/trainingDeckFlow';
	import type { TrainingPrompt, TrainingPromptCategory } from '$lib/server/trainingQueue';

	let { data }: { data: PageData } = $props();

	type ModeTab = 'word' | 'phrase' | 'mixed' | 'review';
	type StyleChoice = 'modern' | 'traditional' | 'both';

	const CONSENT_KEY = 'bebbisch:train-consent:v1';
	const AUTHOR_KEY = 'bebbisch:train-author:v1';
	const STYLE_KEY = 'bebbisch:train-style:v1';
	const AUTO_AI_KEY = 'bebbisch:train-auto-ai:v1';
	const TODAY_COUNT_KEY = 'bebbisch:train-today:v1';

	const CATEGORY_LABELS: Record<TrainingPromptCategory | 'all', string> = {
		all: 'Alle Themen',
		alltag: 'Alltag',
		essen: 'Essen & Trinken',
		unterwegs: 'Basel & ÖV',
		familie: 'Familie & Leute',
		arbeit: 'Arbeit & Technik',
		gefuehle: 'Gefühle & Wetter',
		redewendungen: 'Redewendungen'
	};

	const CATEGORY_ORDER: Array<TrainingPromptCategory | 'all'> = [
		'all',
		'alltag',
		'essen',
		'unterwegs',
		'familie',
		'arbeit',
		'gefuehle',
		'redewendungen'
	];

	// Deck state (override + $derived stays SSR-safe and reactive without Svelte 5 warnings)
	let promptsOverride = $state<TrainingPrompt[] | null>(null);
	let reviewOverride = $state<PageData['reviewEntries'] | null>(null);
	let totalDeckOverride = $state<number | null>(null);
	let completedOverride = $state<number | null>(null);
	let trainingReadinessOverride = $state<PageData['trainingReadiness'] | null>(null);
	const prompts = $derived(promptsOverride ?? data.prompts);
	const reviewEntries = $derived(reviewOverride ?? data.reviewEntries);
	const totalDeckSize = $derived(totalDeckOverride ?? data.stats.totalDeckSize);
	const completedCount = $derived(completedOverride ?? data.stats.completedCount);
	const trainingReadiness = $derived(trainingReadinessOverride ?? data.trainingReadiness);

	// Navigation & preferences
	let activeTab = $state<ModeTab>('word');
	let category = $state<TrainingPromptCategory | 'all'>('all');
	let styleChoice = $state<StyleChoice>('modern');
	let autoAiForPhrases = $state(false);
	let skippedIds = $state<Record<string, boolean>>({});
	let skippedReviewIds = $state<Record<number, boolean>>({});

	// Prompt entry form state
	let inputModern = $state('');
	let inputTraditional = $state('');
	let sameStyle = $state(false);
	let pendingCount = $state(0),
		communityCount = $state(0);
	let modelVersion = $state('');
	let extraTraditional = $state('');
	let extraVariant = $state('');
	let extraNote = $state('');
	let showExtraFields = $state(false);
	let consentAccepted = $state(false);
	let authorName = $state('');
	let editingProfile = $state(false);

	// AI pre-fill state
	let loadingAi = $state(false);
	let aiAbort: AbortController | null = null;
	let aiSuggestedForId = $state<string | null>(null);

	// Review tab state
	let reviewEditing = $state(false);
	let reviewEditStyle = $state<DialectStyle>('modern');
	let drafts = $state({ modern: '', traditional: '' });
	const reviewEditValue = $derived(drafts[reviewEditStyle]);
	let reviewEditNote = $state('');

	// Submission & feedback
	let submitting = $state(false);
	let errorMsg = $state('');
	let toastMsg = $state('');
	let toastTimer: ReturnType<typeof setTimeout> | null = null;
	let todayCount = $state(0);

	// Focus refs
	let primaryInputEl = $state<HTMLInputElement | HTMLTextAreaElement | null>(null);

	function todayStamp(): string {
		return new Date().toISOString().slice(0, 10);
	}

	function showToast(msg: string) {
		toastMsg = msg;
		if (toastTimer) clearTimeout(toastTimer);
		toastTimer = setTimeout(() => {
			toastMsg = '';
		}, 3200);
	}

	function bumpTodayCount() {
		todayCount += 1;
		try {
			localStorage.setItem(TODAY_COUNT_KEY, JSON.stringify({ day: todayStamp(), count: todayCount }));
		} catch {
			// Ignore storage errors
		}
	}

	function savePreference(key: string, value: string) {
		try {
			(key === CONSENT_KEY || key === AUTHOR_KEY ? sessionStorage : localStorage).setItem(key, value);
		} catch {
			// Ignore storage errors
		}
	}

	onMount(() => {
		try {
			localStorage.removeItem(CONSENT_KEY);
			localStorage.removeItem(AUTHOR_KEY);
			if (sessionStorage.getItem(CONSENT_KEY) === '1') {
				consentAccepted = true;
			}

			const savedAuthor = sessionStorage.getItem(AUTHOR_KEY);
			if (savedAuthor && !authorName) {
				authorName = savedAuthor;
			}
			const savedStyle = localStorage.getItem(STYLE_KEY);
			if (savedStyle === 'modern' || savedStyle === 'traditional' || savedStyle === 'both') {
				styleChoice = savedStyle;
			}
			if (localStorage.getItem(AUTO_AI_KEY) === '1') {
				autoAiForPhrases = true;
			}
			const rawToday = localStorage.getItem(TODAY_COUNT_KEY);
			if (rawToday) {
				const parsed = JSON.parse(rawToday);
				if (parsed?.day === todayStamp() && typeof parsed.count === 'number') {
					todayCount = parsed.count;
				}
			}
		} catch {
			// Ignore malformed storage
		}

		// Focus immediately on desktop
		if (window.innerWidth >= 768) {
			primaryInputEl?.focus();
		}
	});

	onDestroy(() => {
		if (toastTimer) clearTimeout(toastTimer);
		aiAbort?.abort();
	});

	const openWordCount = $derived(
		prompts.filter((p) => !skippedIds[p.id] && p.entryType === 'word' && promptMatchesStyleChoice(p, styleChoice))
			.length
	);
	const openPhraseCount = $derived(
		prompts.filter((p) => !skippedIds[p.id] && p.entryType === 'phrase' && promptMatchesStyleChoice(p, styleChoice))
			.length
	);
	const openReviewCount = $derived(reviewEntries.filter((e) => !skippedReviewIds[e.id]).length);

	const filteredPrompts = $derived(
		filterDeckPrompts(prompts, {
			skippedIds,
			activeTab,
			category,
			styleChoice
		})
	);

	const oppositeStyleHint = $derived(
		countOppositeStylePrompts(prompts, {
			skippedIds,
			activeTab,
			category,
			styleChoice
		})
	);

	const currentPrompt = $derived<TrainingPrompt | null>(filteredPrompts[0] ?? null);
	const activeCardStyle = $derived<StyleChoice>(resolveCardStyle(currentPrompt, styleChoice));
	const hasRequiredInput = $derived(
		activeCardStyle === 'modern'
			? Boolean(inputModern.trim())
			: activeCardStyle === 'traditional'
				? Boolean(inputTraditional.trim())
				: Boolean(inputModern.trim() || inputTraditional.trim())
	);

	const remainingReviews = $derived(reviewEntries.filter((e) => !skippedReviewIds[e.id]));
	const currentReview = $derived(remainingReviews[0] ?? null);

	// Gentle non-blocking dialect hints (only for currently visible input fields)
	const dialectHints = $derived.by(() => {
		if (!currentPrompt) return [];
		const hints: string[] = [];
		if ((activeCardStyle === 'modern' || activeCardStyle === 'both') && inputModern.trim().length >= 3) {
			const res = checkDialectOutput(inputModern.trim(), 'modern', currentPrompt.de);
			for (const v of res.violations.slice(0, 2)) {
				hints.push(`Modern: ${v.hint}`);
			}
		}
		if ((activeCardStyle === 'traditional' || activeCardStyle === 'both') && inputTraditional.trim().length >= 3) {
			const res = checkDialectOutput(inputTraditional.trim(), 'traditional', currentPrompt.de);
			for (const v of res.violations.slice(0, 2)) {
				hints.push(`Traditionell: ${v.hint}`);
			}
		}
		return hints;
	});

	// Auto-load AI suggestion for phrase cards when opt-in toggle is active
	$effect(() => {
		const prompt = currentPrompt;
		const tab = activeTab;
		if (
			tab !== 'review' &&
			prompt &&
			prompt.entryType === 'phrase' &&
			autoAiForPhrases &&
			data.hasAiSuggest &&
			aiSuggestedForId !== prompt.id
		) {
			void fetchAiSuggestion(prompt);
		}
	});

	function resetCardInputs() {
		sameStyle = false;
		modelVersion = '';
		extraTraditional = '';
		inputModern = '';
		inputTraditional = '';
		extraVariant = '';
		extraNote = '';
		showExtraFields = false;
		errorMsg = '';
		aiSuggestedForId = null;
		aiAbort?.abort();
		loadingAi = false;
	}

	async function focusPrimaryInput() {
		await tick();
		if (typeof window !== 'undefined' && window.innerWidth >= 768) {
			primaryInputEl?.focus();
		}
	}

	function selectTab(next: ModeTab) {
		if (activeTab === next) return;
		activeTab = next;
		reviewEditing = false;
		resetCardInputs();
		if (next !== 'review') {
			void focusPrimaryInput();
		}
	}

	function selectStyleChoice(next: StyleChoice) {
		if (styleChoice === next) return;
		const prevId = currentPrompt?.id;
		aiAbort?.abort();
		styleChoice = next;
		errorMsg = '';
		savePreference(STYLE_KEY, next);
		const nextFirst = filterDeckPrompts(prompts, {
			skippedIds,
			activeTab,
			category,
			styleChoice: next
		})[0];
		if (nextFirst?.id !== prevId) {
			resetCardInputs();
		}
		void focusPrimaryInput();
	}

	function toggleAutoAi() {
		autoAiForPhrases = !autoAiForPhrases;
		savePreference(AUTO_AI_KEY, autoAiForPhrases ? '1' : '0');
	}

	async function fetchAiSuggestion(prompt: TrainingPrompt) {
		if (!data.hasAiSuggest) return;
		aiAbort?.abort();
		const controller = new AbortController();
		aiAbort = controller;
		loadingAi = true;
		errorMsg = '';
		aiSuggestedForId = prompt.id;
		const cardStyle = resolveCardStyle(prompt, styleChoice);

		try {
			const reqStyle: DialectStyle = cardStyle === 'traditional' ? 'traditional' : 'modern';
			const res = await fetch('/api/translate', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					text: prompt.de,
					direction: 'de-to-bs',
					style: reqStyle
				}),
				signal: controller.signal
			});
			const payload = await res.json();
			if (controller.signal.aborted) return;
			if (!res.ok) throw new Error(payload.error ?? 'KI-Vorschlag nicht verfügbar.');

			if (currentPrompt?.id !== prompt.id) return;
			modelVersion = payload.modelVersion ?? payload.modelName ?? '';
			if (payload.qualityWarnings?.length) errorMsg = payload.qualityWarnings.join(' ');
			if (cardStyle === 'modern') {
				inputModern = String(payload.translation ?? '').trim();
			} else if (cardStyle === 'traditional') {
				inputTraditional = String(payload.translation ?? '').trim();
			} else {
				inputModern = String(payload.translation ?? '').trim();
				inputTraditional = payload.matchedEntryId ? String(payload.otherStyleTranslation ?? '').trim() : '';
			}
			await focusPrimaryInput();
		} catch (err) {
			if (err instanceof DOMException && err.name === 'AbortError') return;
			errorMsg = err instanceof Error ? err.message : 'KI-Vorschlag fehlgeschlagen.';
		} finally {
			if (aiAbort === controller) {
				loadingAi = false;
			}
		}
	}

	function skipCurrentPrompt() {
		if (!currentPrompt) return;
		skippedIds = { ...skippedIds, [currentPrompt.id]: true };
		resetCardInputs();
		void focusPrimaryInput();
	}

	function resetSkippedPrompts() {
		skippedIds = {};
		resetCardInputs();
		void focusPrimaryInput();
	}

	async function submitPromptCard(e?: Event) {
		e?.preventDefault();
		const prompt = currentPrompt;
		if (!prompt || submitting) return;
		errorMsg = '';

		const cardStyle = resolveCardStyle(prompt, styleChoice);
		const mod = cardStyle === 'traditional' ? '' : inputModern.trim();
		const trad = cardStyle === 'modern' ? '' : inputTraditional.trim();

		if (prompt.missing === 'modern' && !mod) {
			errorMsg = 'Bitte gib die noch fehlende moderne Form (Baseldütsch) ein.';
			return;
		}
		if (prompt.missing === 'traditional' && !trad) {
			errorMsg = 'Bitte gib die noch fehlende traditionelle Form (Baseldytsch) ein.';
			return;
		}
		if (!mod && !trad) {
			errorMsg = 'Bitte gib mindestens eine Basler Übersetzung ein.';
			return;
		}
		if (!consentAccepted) {
			errorMsg = 'Bitte bestätige einmalig die CC BY-SA 4.0 Freigabe für diese Session.';
			return;
		}

		const variantList = extraVariant
			.split(',')
			.map((v) => v.trim())
			.filter(Boolean)
			.slice(0, 6);

		const pii = checkForSensitiveData(prompt.de, mod, trad, extraNote, ...variantList);
		if (!pii.ok) {
			errorMsg = `Datenschutz: ${pii.reasons.join(' · ')}`;
			return;
		}

		const effectiveSameStyle = !prompt.missing && sameStyle && (!mod || !trad || mod === trad);

		submitting = true;
		try {
			const res = await fetch('/api/entries', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					entryType: prompt.entryType,
					de: prompt.de,
					bsModern: mod,
					sameStyle: effectiveSameStyle,
					modelVersion,
					bsTraditional: trad,
					variantsModern: cardStyle === 'traditional' ? [] : variantList,
					variantsTraditional:
						cardStyle === 'modern'
							? []
							: cardStyle === 'both'
								? extraTraditional
										.split(',')
										.map((s) => s.trim())
										.filter(Boolean)
								: variantList,
					grammarTags: ['trainieren', prompt.category],
					notes: extraNote.trim(),
					authorName: authorName.trim() || 'Community',
					licenseAccepted: true
				})
			});
			const payload = await res.json();
			if (!res.ok) {
				errorMsg = payload.error ?? 'Speichern fehlgeschlagen.';
				return;
			}

			// Remember consent & optional author name for the whole session
			savePreference(CONSENT_KEY, '1');
			if (authorName.trim()) {
				savePreference(AUTHOR_KEY, authorName.trim());
			}
			editingProfile = false;

			// Remove answered prompt from deck and advance immediately
			promptsOverride = prompts.filter((p) => p.id !== prompt.id);
			if (!prompt.missing) {
				if (payload.pending) pendingCount++;
				else communityCount++;
			} else {
				const res = await fetch('/api/train').catch(() => null);
				if (res?.ok) {
					const next = await res.json();
					pendingCount = (next.stats?.pendingCount ?? 0) - data.stats.pendingCount;
					communityCount = (next.stats?.communityCount ?? 0) - data.stats.communityCount;
					if (next.trainingReadiness) trainingReadinessOverride = next.trainingReadiness;
				}
			}
			bumpTodayCount();
			resetCardInputs();
			showToast(
				payload.pending
					? 'Merci! Gespeichert (erscheint nach kurzer Prüfung). +1'
					: 'Merci! Direkt im Wörterbuch gespeichert. +1'
			);
			await focusPrimaryInput();
		} catch {
			errorMsg = 'Keine Verbindung zum Server. Bitte gleich nochmals versuchen.';
		} finally {
			submitting = false;
		}
	}

	// Review tab handlers
	async function approveCurrentReview(style: DialectStyle) {
		const entry = currentReview;
		if (!entry || submitting) return;
		submitting = true;
		errorMsg = '';
		try {
			const res = await fetch(`/api/entries/${entry.id}/vote`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					vote: 'up',
					style,
					value: style === 'modern' ? entry.bsModern : entry.bsTraditional
				})
			});
			if (!res.ok) {
				const payload = await res.json().catch(() => ({}));
				throw new Error(payload.error ?? 'Bestätigung fehlgeschlagen.');
			}
			reviewOverride = reviewEntries.filter((e) => e.id !== entry.id);
			reviewEditing = false;
			bumpTodayCount();
			showToast('Merci! Deine Stimme wurde gespeichert. +1');
		} catch (err) {
			errorMsg = err instanceof Error ? err.message : 'Bestätigung fehlgeschlagen.';
		} finally {
			submitting = false;
		}
	}

	function openReviewEdit() {
		if (!currentReview) return;
		reviewEditing = true;
		reviewEditStyle = 'modern';
		drafts = { modern: currentReview.bsModern, traditional: currentReview.bsTraditional };
		reviewEditNote = '';
		errorMsg = '';
	}

	async function submitReviewCorrection(e: SubmitEvent) {
		e.preventDefault();
		const entry = currentReview;
		if (!entry || submitting) return;
		const proposed = reviewEditValue.trim();
		if (
			!consentAccepted ||
			proposed === (reviewEditStyle === 'modern' ? entry.bsModern : entry.bsTraditional)
		) {
			errorMsg = 'Bitte die Form ändern und die Lizenz bestätigen.';
			return;
		}
		if (!proposed) {
			errorMsg = 'Bitte einen Verbesserungsvorschlag eingeben.';
			return;
		}

		const pii = checkForSensitiveData(entry.de, proposed, reviewEditNote, authorName);
		if (!pii.ok) {
			errorMsg = `Datenschutz: ${pii.reasons.join(' · ')}`;
			return;
		}

		submitting = true;
		errorMsg = '';
		try {
			const res = await fetch('/api/suggestions', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					entryId: entry.id,
					kind: 'correction',
					licenseAccepted: consentAccepted,
					sourceText: entry.de,
					direction: 'de-to-bs',
					dialectStyle: reviewEditStyle,
					proposedTranslation: proposed,
					notes: reviewEditNote.trim(),
					authorName: authorName.trim() || 'Community'
				})
			});
			const payload = await res.json();
			if (!res.ok) {
				errorMsg = payload.error ?? 'Senden fehlgeschlagen.';
				return;
			}
			reviewOverride = reviewEntries.filter((e) => e.id !== entry.id);
			reviewEditing = false;
			bumpTodayCount();
			showToast('Merci! Verbesserungsvorschlag eingereicht. +1');
		} catch {
			errorMsg = 'Keine Verbindung zum Server.';
		} finally {
			submitting = false;
		}
	}

	function skipCurrentReview() {
		if (!currentReview) return;
		skippedReviewIds = { ...skippedReviewIds, [currentReview.id]: true };
		reviewEditing = false;
		errorMsg = '';
	}

	async function reloadDeck() {
		try {
			const res = await fetch('/api/train');
			if (!res.ok) return;
			const next = await res.json();
			promptsOverride = next.prompts ?? [];
			reviewOverride = next.reviewEntries ?? [];
			totalDeckOverride = next.stats?.totalDeckSize ?? totalDeckSize;
			pendingCount = (next.stats?.pendingCount ?? 0) - data.stats.pendingCount;
			communityCount = (next.stats?.communityCount ?? 0) - data.stats.communityCount;
			completedOverride = next.stats?.completedCount ?? completedCount;
			if (next.trainingReadiness) trainingReadinessOverride = next.trainingReadiness;
			skippedIds = {};
			skippedReviewIds = {};
			resetCardInputs();
			showToast('Kartenstapel neu gemischt.');
		} catch {
			// Ignore transient network errors
		}
	}

	function handlePromptTextareaKeydown(e: KeyboardEvent) {
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			void submitPromptCard();
		}
	}

	function handleWindowKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			if (activeTab === 'review') {
				if (reviewEditing) {
					reviewEditing = false;
				} else {
					skipCurrentReview();
				}
			} else if (currentPrompt) {
				skipCurrentPrompt();
			}
			return;
		}

		// Fast keyboard review flow on the Prüfen tab when not typing in an input
		if (activeTab === 'review' && currentReview && !reviewEditing && !submitting) {
			const tag = (e.target as HTMLElement | null)?.tagName;
			if (tag && ['BUTTON', 'INPUT', 'TEXTAREA', 'A', 'SELECT'].includes(tag)) return;
			if (e.key.toLowerCase() === 'e') {
				e.preventDefault();
				openReviewEdit();
			}
		}
	}

	const progressPct = $derived(
		totalDeckSize > 0 ? Math.min(100, Math.round((completedCount / totalDeckSize) * 100)) : 0
	);
</script>

<svelte:head>
	<title>Bebbisch trainieren – Wörter &amp; Sätze beitragen | Bebbisch.ch</title>
	<meta
		name="description"
		content="Hilf mit, das offene Baseldeutsch-Wörterbuch und Sprachmodell Karte für Karte zu trainieren – mit fehlenden Wörtern, Alltagssätzen und 1-Klick-Prüfung."
	/>
</svelte:head>

<svelte:window onkeydown={handleWindowKeydown} />

<section class="mx-auto max-w-3xl px-4 pb-16 pt-5 sm:px-6 sm:pt-8">
	<!-- Header -->
	<div class="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
		<div>
			<div class="flex flex-wrap items-center gap-2">
				<h1 class="text-xl font-extrabold tracking-tight text-basel-ink sm:text-2xl">Bebbisch trainieren</h1>
				<span
					class="inline-flex items-center rounded-full border border-amber-200/90 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-900"
				>
					Community-Training
				</span>
			</div>
			<p class="mt-1 text-xs leading-relaxed text-stone-600 sm:text-sm">
				Deine Vorschläge werden geprüft und können in eine künftige Modellversion einfliessen.
			</p>
		</div>

		<!-- Session Counter -->
		<div class="flex shrink-0 items-center gap-2 self-start sm:self-end">
			<span
				class="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-white px-3 py-1 text-xs font-semibold text-basel-ink shadow-2xs tabular-nums"
			>
				<span class="h-2 w-2 rounded-full {todayCount > 0 ? 'bg-emerald-500' : 'bg-stone-300'}"></span>
				Heute: {todayCount}
			</span>
			<button
				type="button"
				onclick={reloadDeck}
				title="Karten neu mischen"
				class="inline-flex min-h-8 items-center rounded-full border border-hairline bg-white px-2.5 text-xs font-medium text-stone-600 transition hover:bg-surface-subtle hover:text-basel-ink cursor-pointer"
			>
				Mischen
			</button>
		</div>
	</div>

	<a href="/trainieren/saetze" class="mb-4 flex min-h-14 items-center justify-between gap-3 rounded-2xl border border-hairline bg-white px-4 py-3 text-sm hover:border-basel-red">
 <span><strong>Satzwerkstatt</strong><span class="ml-2 text-stone-600">60 Aufträge für echte Alltagssätze</span></span><span aria-hidden="true" class="text-lg text-basel-red">→</span>
 </a>

	<!-- Overall Progress Bar -->
	<div class="mb-4 rounded-2xl border border-hairline bg-white px-4 py-3 shadow-2xs">
		<div class="flex items-center justify-between gap-2 text-xs">
			<span class="font-medium text-stone-600"> In beiden Stilen bestätigt </span>
			<span class="font-semibold text-basel-ink tabular-nums">
				{completedCount} / {totalDeckSize} ({progressPct} %)
			</span>
		</div>
		<div class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle">
			<div
				class="h-full rounded-full bg-basel-ink transition-all duration-300"
				style="width: {progressPct}%"
			></div>
		</div>
	</div>

	{#if trainingReadiness}
		<div class="mb-5 rounded-2xl border border-hairline bg-white px-4 py-3 shadow-2xs" data-testid="training-readiness-card">
			<div class="flex flex-wrap items-center justify-between gap-2 text-xs">
				<div class="flex flex-wrap items-center gap-2">
					<span class="font-semibold text-basel-ink">Nächstes KI-Modell-Training</span>
					<span
						class="inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold {trainingReadiness.status ===
						'overdue'
							? 'border-red-200 bg-red-50 text-basel-red'
							: trainingReadiness.status === 'recommended'
								? 'border-emerald-200 bg-emerald-50 text-emerald-800'
								: trainingReadiness.status === 'approaching'
									? 'border-amber-200 bg-amber-50 text-amber-900'
									: 'border-stone-200 bg-paper text-stone-700'}"
					>
						{trainingReadiness.statusLabel}
					</span>
				</div>
				<span class="font-semibold text-basel-ink tabular-nums">
					{trainingReadiness.newPointsSinceBaseline} / {trainingReadiness.targetPoints} Pkt. ({trainingReadiness.progressPercent} %)
				</span>
			</div>
			<div class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle">
				<div
					class="h-full rounded-full transition-all duration-300 {trainingReadiness.status === 'overdue'
						? 'bg-basel-red'
						: trainingReadiness.status === 'recommended'
							? 'bg-emerald-600'
							: trainingReadiness.status === 'approaching'
								? 'bg-amber-500'
								: 'bg-stone-500'}"
					style="width: {trainingReadiness.progressPercent}%"
				></div>
			</div>
			<p class="mt-2 text-xs leading-relaxed text-stone-600">
				{trainingReadiness.summary}
				{#if trainingReadiness.lastTrainedLabel}
					<span class="text-stone-500"> · Stand: {trainingReadiness.lastTrainedLabel}</span>
				{/if}
			</p>
		</div>
	{/if}

	<p class="mb-4 text-sm text-stone-700">
		{data.stats.pendingCount + pendingCount} vorgeschlagen · {data.stats.communityCount + communityCount} öffentlich
		und offen · Prüfen zeigt eine Auswahl von bis zu 60 Karten.
	</p>
	<div class="mb-4 flex flex-wrap items-center justify-between gap-2.5">
		<div
			class="grid grid-cols-2 sm:flex rounded-xl border border-hairline bg-white p-0.5 text-xs font-semibold shadow-2xs"
			role="group"
			aria-label="Trainingsmodus"
		>
			<button
				type="button"
				aria-pressed={activeTab === 'word'}
				onclick={() => selectTab('word')}
				class="min-h-9 rounded-lg px-3 transition cursor-pointer {activeTab === 'word'
					? 'bg-basel-ink text-white'
					: 'text-stone-600 hover:text-basel-ink'}"
			>
				Wörter <span class="ml-1 opacity-70 tabular-nums">{openWordCount}</span>
			</button>
			<button
				type="button"
				aria-pressed={activeTab === 'phrase'}
				onclick={() => selectTab('phrase')}
				class="min-h-9 rounded-lg px-3 transition cursor-pointer {activeTab === 'phrase'
					? 'bg-basel-ink text-white'
					: 'text-stone-600 hover:text-basel-ink'}"
			>
				Sätze <span class="ml-1 opacity-70 tabular-nums">{openPhraseCount}</span>
			</button>
			<button
				type="button"
				aria-pressed={activeTab === 'mixed'}
				onclick={() => selectTab('mixed')}
				class="min-h-9 rounded-lg px-3 transition cursor-pointer {activeTab === 'mixed'
					? 'bg-basel-ink text-white'
					: 'text-stone-600 hover:text-basel-ink'}"
			>
				Gemischt
			</button>
			<button
				type="button"
				aria-pressed={activeTab === 'review'}
				onclick={() => selectTab('review')}
				class="min-h-9 rounded-lg px-3 transition cursor-pointer {activeTab === 'review'
					? 'bg-emerald-700 text-white'
					: 'text-stone-600 hover:text-basel-ink'}"
			>
				Prüfen <span class="ml-1 opacity-75 tabular-nums">{openReviewCount}</span>
			</button>
		</div>

		{#if activeTab !== 'review'}
			<div
				class="inline-flex rounded-xl border border-hairline bg-white p-0.5 text-xs font-semibold shadow-2xs"
				role="group"
				aria-label="Dein Basler Stil"
			>
				<button
					type="button"
					aria-pressed={styleChoice === 'modern'}
					onclick={() => selectStyleChoice('modern')}
					class="min-h-9 rounded-lg px-2.5 transition cursor-pointer {styleChoice === 'modern'
						? 'bg-basel-ink text-white'
						: 'text-stone-600 hover:text-basel-ink'}"
				>
					Modern
				</button>
				<button
					type="button"
					aria-pressed={styleChoice === 'traditional'}
					onclick={() => selectStyleChoice('traditional')}
					class="min-h-9 rounded-lg px-2.5 transition cursor-pointer {styleChoice === 'traditional'
						? 'bg-basel-red text-white'
						: 'text-stone-600 hover:text-basel-ink'}"
				>
					Traditionell
				</button>
				<button
					type="button"
					aria-pressed={styleChoice === 'both'}
					onclick={() => selectStyleChoice('both')}
					class="min-h-9 rounded-lg px-2.5 transition cursor-pointer {styleChoice === 'both'
						? 'bg-stone-800 text-white'
						: 'text-stone-600 hover:text-basel-ink'}"
				>
					Beide
				</button>
			</div>
		{/if}
	</div>

	<!-- Topic Filter Pills (only for Word / Phrase / Mixed tabs) -->
	{#if activeTab !== 'review'}
		<div class="no-scrollbar mb-4 flex gap-1.5 overflow-x-auto pb-1">
			{#each CATEGORY_ORDER as cat}
				<button
					type="button"
					aria-pressed={category === cat}
					onclick={() => {
						category = cat;
						resetCardInputs();
						void focusPrimaryInput();
					}}
					class="shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition cursor-pointer {category ===
					cat
						? 'border-basel-ink bg-basel-ink text-white'
						: 'border-hairline bg-white text-stone-600 hover:bg-surface-subtle hover:text-basel-ink'}"
				>
					{CATEGORY_LABELS[cat]}
				</button>
			{/each}
		</div>
	{/if}

	<!-- ================================================================== -->
	<!-- MODE 1–3: UNKNOWN WORDS & SENTENCES FLASHCARD FLOW                 -->
	<!-- ================================================================== -->
	{#if activeTab !== 'review'}
		{#if currentPrompt}
			<form
				onsubmit={submitPromptCard}
				class="rounded-3xl border border-hairline bg-white shadow-[0_2px_14px_-4px_rgba(20,20,19,0.07)]"
			>
				<!-- Card Top Bar -->
				<div
					class="flex flex-wrap items-center justify-between gap-2 border-b border-hairline bg-paper/75 px-5 py-3"
				>
					<div class="flex flex-wrap items-center gap-2">
						<span
							class="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold {currentPrompt.entryType ===
							'phrase'
								? 'bg-sky-50 text-sky-900 border border-sky-200/80'
								: 'bg-stone-100 text-stone-700 border border-stone-200/80'}"
						>
							{currentPrompt.entryType === 'phrase' ? 'Satz' : 'Wort'}
						</span>
						<span class="text-xs font-medium text-stone-600">
							{CATEGORY_LABELS[currentPrompt.category]}
						</span>
					</div>
					<span class="text-xs font-medium text-stone-600 tabular-nums">
						Noch {filteredPrompts.length}
						{filteredPrompts.length === 1 ? 'Karte' : 'Karten'}
					</span>
				</div>

				<!-- Prompt Body -->
				<div class="p-5 sm:p-7">
					<span class="block text-xs font-semibold uppercase tracking-wider text-stone-600">
						Wie sagst du das auf Basler Mundart?
					</span>
					<p class="mt-2 text-2xl font-bold leading-snug tracking-tight text-basel-ink sm:text-3xl">
						{currentPrompt.de}
					</p>
					{#if currentPrompt.missing}
						<div class="mt-2 flex flex-wrap items-center gap-2 text-xs">
							<span
								class="inline-flex items-center rounded-full border px-2.5 py-0.5 font-semibold {currentPrompt.missing ===
								'traditional'
									? 'border-red-200 bg-red-50 text-basel-red'
									: 'border-stone-200 bg-paper text-basel-ink'}"
							>
								Noch gesucht: {currentPrompt.missing === 'modern'
									? 'Modernes Baseldütsch'
									: 'Traditionelles Baseldytsch'}
							</span>
							{#if currentPrompt.existingForm}
								<span class="text-stone-600">
									{currentPrompt.missing === 'traditional' ? 'Modern' : 'Traditionell'} bereits im Wörterbuch:
									<strong class="font-semibold text-basel-ink">«{currentPrompt.existingForm}»</strong>
								</span>
							{/if}
						</div>
					{/if}

					<!-- Optional AI Pre-fill Bar (only for phrases, never biases single words) -->
					{#if currentPrompt.entryType === 'phrase' && data.hasAiSuggest}
						<div
							class="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-hairline bg-paper/70 px-3.5 py-2"
						>
							<button
								type="button"
								onclick={() => fetchAiSuggestion(currentPrompt)}
								disabled={loadingAi}
								class="inline-flex items-center gap-1.5 text-xs font-semibold text-basel-ink transition hover:text-basel-red disabled:opacity-50 cursor-pointer"
							>
								<span>{loadingAi ? 'Bebbisch-MT denkt nach…' : 'KI-Vorschlag zum Korrigieren laden'}</span>
							</button>
							<label class="inline-flex items-center gap-1.5 text-xs text-stone-600 cursor-pointer select-none">
								<input
									type="checkbox"
									checked={autoAiForPhrases}
									onchange={toggleAutoAi}
									class="h-3.5 w-3.5 rounded border-stone-300 accent-basel-ink"
								/>
								<span>Bei Sätzen automatisch</span>
							</label>
						</div>
					{/if}

					<!-- Input Fields -->
					<div class="mt-5 space-y-3.5">
						{#if activeCardStyle === 'modern' || activeCardStyle === 'both'}
							<div>
								<label
									for="train-modern"
									class="mb-1.5 flex items-center justify-between text-xs font-semibold text-stone-600"
								>
									<span>Modernes Baseldütsch</span>
									{#if activeCardStyle === 'both'}
										<span class="font-normal text-stone-600">Tab fürs nächste Feld · mind. 1 Feld</span>
									{/if}
								</label>
								{#if currentPrompt.entryType === 'phrase'}
									<textarea
										id="train-modern"
										bind:this={primaryInputEl}
										bind:value={inputModern}
										onkeydown={handlePromptTextareaKeydown}
										rows="2"
										autocomplete="off"
										placeholder="So würdest du den Satz im Alltag sagen…"
										class="w-full resize-none rounded-2xl border border-hairline bg-paper/50 px-4 py-3 text-base leading-relaxed font-medium text-basel-ink placeholder:text-stone-600 transition focus:border-basel-ink focus:bg-white focus:outline-none sm:text-lg"
									></textarea>
								{:else}
									<input
										id="train-modern"
										bind:this={primaryInputEl}
										bind:value={inputModern}
										type="text"
										autocomplete="off"
										placeholder="Auf Baseldütsch …"
										class="w-full rounded-2xl border border-hairline bg-paper/50 px-4 py-3 text-base font-medium text-basel-ink placeholder:text-stone-600 transition focus:border-basel-ink focus:bg-white focus:outline-none sm:text-lg"
									/>
								{/if}
							</div>
						{/if}

						{#if activeCardStyle === 'traditional' || activeCardStyle === 'both'}
							<div>
								<label
									for="train-trad"
									class="mb-1.5 flex items-center justify-between text-xs font-semibold text-basel-red"
								>
									<span>Traditionelles Baseldytsch</span>
									<span class="font-normal text-stone-600">Entrundung · k-Anlaut · Lenisierung</span>
								</label>
								{#if currentPrompt.entryType === 'phrase'}
									{#if activeCardStyle === 'traditional'}
										<textarea
											id="train-trad"
											bind:this={primaryInputEl}
											bind:value={inputTraditional}
											onkeydown={handlePromptTextareaKeydown}
											rows="2"
											autocomplete="off"
											placeholder="Satz im traditionellen Baseldytsch…"
											class="w-full resize-none rounded-2xl border border-hairline bg-paper/50 px-4 py-3 text-base leading-relaxed font-medium text-basel-ink placeholder:text-stone-600 transition focus:border-basel-red focus:bg-white focus:outline-none sm:text-lg"
										></textarea>
									{:else}
										<textarea
											id="train-trad"
											bind:value={inputTraditional}
											onkeydown={handlePromptTextareaKeydown}
											rows="2"
											autocomplete="off"
											placeholder="Optional – falls du auch die traditionelle Form kennst…"
											class="w-full resize-none rounded-2xl border border-hairline bg-paper/50 px-4 py-3 text-base leading-relaxed font-medium text-basel-ink placeholder:text-stone-600 transition focus:border-basel-red focus:bg-white focus:outline-none sm:text-lg"
										></textarea>
									{/if}
								{:else if activeCardStyle === 'traditional'}
									<input
										id="train-trad"
										bind:this={primaryInputEl}
										bind:value={inputTraditional}
										type="text"
										autocomplete="off"
										placeholder="Wort im traditionellen Baseldytsch…"
										class="w-full rounded-2xl border border-hairline bg-paper/50 px-4 py-3 text-base font-medium text-basel-ink placeholder:text-stone-600 transition focus:border-basel-red focus:bg-white focus:outline-none sm:text-lg"
									/>
								{:else}
									<input
										id="train-trad"
										bind:value={inputTraditional}
										type="text"
										autocomplete="off"
										placeholder="Optional – falls du auch die traditionelle Form kennst…"
										class="w-full rounded-2xl border border-hairline bg-paper/50 px-4 py-3 text-base font-medium text-basel-ink placeholder:text-stone-600 transition focus:border-basel-red focus:bg-white focus:outline-none sm:text-lg"
									/>
								{/if}
							</div>
						{/if}
					</div>

					<!-- Gentle Non-Blocking Dialect Tip -->
					{#if dialectHints.length > 0}
						<div
							class="mt-3 rounded-xl border border-amber-200/80 bg-amber-50/70 px-3.5 py-2 text-xs text-amber-900"
						>
							<strong class="font-semibold">Kurzer Hinweis:</strong>
							{dialectHints.join(' · ')}
						</div>
					{/if}

					<!-- Error Message -->
					{#if errorMsg}
						<div
							class="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-800"
						>
							{errorMsg}
						</div>
					{/if}

					{#if currentPrompt.missing && currentPrompt.existingForm}
						<div class="mt-3.5">
							<button
								type="button"
								onclick={() => {
									const existing = currentPrompt?.existingForm ?? '';
									if (currentPrompt?.missing === 'traditional') {
										inputTraditional = existing;
									} else if (currentPrompt?.missing === 'modern') {
										inputModern = existing;
									}
									errorMsg = '';
									void focusPrimaryInput();
								}}
								class="inline-flex items-center gap-1.5 rounded-xl border border-hairline bg-paper px-3 py-1.5 text-xs font-semibold text-basel-ink transition hover:bg-surface-subtle cursor-pointer"
							>
								<span>
									In beiden Stilen gleich («{currentPrompt.existingForm}» übernehmen)
								</span>
							</button>
						</div>
					{:else if !currentPrompt.missing && (inputModern.trim() === inputTraditional.trim() || !inputModern.trim() || !inputTraditional.trim())}
						<label class="mt-3.5 inline-flex items-center gap-2 text-xs font-medium text-stone-700 cursor-pointer">
							<input
								type="checkbox"
								bind:checked={sameStyle}
								class="h-4 w-4 rounded border-stone-300 accent-basel-ink"
							/>
							<span>In beiden Stilen gleich geschrieben</span>
						</label>
					{/if}

					<div class="mt-3">
						<button
							type="button"
							onclick={() => (showExtraFields = !showExtraFields)}
							class="text-xs font-medium text-stone-600 transition hover:text-basel-ink cursor-pointer"
						>
							{showExtraFields
								? '− Zusatzfelder ausblenden'
								: '+ Weitere Schreibvariante oder Hinweis (optional)'}
						</button>

						{#if showExtraFields}
							<div class="mt-2.5 grid gap-2.5 sm:grid-cols-2">
								<label class="block text-xs font-medium text-stone-700">
									{activeCardStyle === 'traditional' ? 'Traditionelle' : 'Moderne'} Varianten (optional)
									<input
										type="text"
										aria-label="Weitere Varianten"
										bind:value={extraVariant}
										placeholder="Mit Komma trennen"
										class="mt-1 w-full rounded-xl border border-hairline bg-paper/50 px-3 py-2 text-xs font-normal text-basel-ink transition focus:border-basel-ink focus:bg-white focus:outline-none"
									/>
								</label>
								{#if activeCardStyle === 'both'}
									<label class="block text-xs font-medium text-stone-700">
										Traditionelle Varianten (optional)
										<input
											type="text"
											aria-label="Traditionelle Varianten"
											bind:value={extraTraditional}
											placeholder="Mit Komma trennen"
											class="mt-1 w-full rounded-xl border border-hairline bg-paper/50 px-3 py-2 text-xs font-normal text-basel-ink transition focus:border-basel-red focus:bg-white focus:outline-none"
										/>
									</label>
								{/if}
								<label class="block text-xs font-medium text-stone-700 {activeCardStyle === 'both' ? 'sm:col-span-2' : ''}">
									Hinweis (optional)
									<input
										type="text"
										aria-label="Kurze Notiz"
										bind:value={extraNote}
										placeholder="Kurze Notiz (z. B. Kontext, Aussprache)"
										class="mt-1 w-full rounded-xl border border-hairline bg-paper/50 px-3 py-2 text-xs font-normal text-basel-ink transition focus:border-basel-ink focus:bg-white focus:outline-none"
									/>
								</label>
							</div>
						{/if}
					</div>

					<!-- One-Time CC BY-SA 4.0 Consent & Optional Nickname -->
					<div class="mt-4 border-t border-hairline/70 pt-3.5">
						{#if !consentAccepted || editingProfile}
							<div class="space-y-2.5">
								<label class="flex items-start gap-2.5 text-xs text-stone-600 cursor-pointer">
									<input
										type="checkbox"
										bind:checked={consentAccepted}
										onchange={(e) => savePreference(CONSENT_KEY, e.currentTarget.checked ? '1' : '0')}
										class="mt-0.5 h-4 w-4 shrink-0 rounded border-stone-300 accent-basel-ink"
									/>
									<span>
										Ich gebe meine Beiträge unter <strong class="font-semibold text-basel-ink">
											CC BY-SA 4.0
										</strong>
										(Open Data) für Bebbisch.ch frei
										<span class="text-stone-500">(gilt für diese Sitzung)</span>.
									</span>
								</label>
								<div class="flex flex-wrap items-center gap-2">
									<input
										type="text"
										bind:value={authorName}
										maxlength="40"
										placeholder="Dein Spitzname (optional, sonst «Community»)"
										class="w-full max-w-xs rounded-xl border border-hairline bg-paper/50 px-3 py-1.5 text-xs text-basel-ink transition focus:border-basel-ink focus:bg-white focus:outline-none"
									/>
									{#if editingProfile}
										<button
											type="button"
											onclick={() => {
												if (authorName.trim()) savePreference(AUTHOR_KEY, authorName.trim());
												editingProfile = false;
											}}
											class="rounded-xl border border-hairline bg-white px-2.5 py-1.5 text-xs font-semibold text-basel-ink hover:bg-surface-subtle cursor-pointer"
										>
											Fertig
										</button>
									{/if}
								</div>
							</div>
						{:else}
							<div class="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-600">
								<span>
									✓ CC BY-SA 4.0 aktiv · Beitrag als
									<strong class="font-semibold text-basel-ink">{authorName.trim() || 'Community'}</strong>
									{#if data.isModerator}
										<span
											class="ml-1 rounded-full bg-emerald-50 px-1.5 py-0.5 text-xs font-semibold text-emerald-700"
										>
											Direkt live
										</span>
									{/if}
								</span>
								<button
									type="button"
									onclick={() => (editingProfile = true)}
									class="underline decoration-stone-300 underline-offset-2 hover:text-basel-ink cursor-pointer"
								>
									ändern
								</button>
							</div>
						{/if}
					</div>
				</div>

				<!-- Card Action Footer (safe-area aware above mobile bottom tab bar) -->
				<div
					class="sticky bottom-[calc(3.5rem+max(0.5rem,env(safe-area-inset-bottom)))] z-10 flex flex-wrap items-center justify-between gap-2 rounded-b-3xl border-t border-hairline bg-paper/95 px-4 py-3.5 backdrop-blur-xs md:bottom-0"
				>
					<button
						type="button"
						onclick={skipCurrentPrompt}
						class="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-hairline bg-white px-4 text-xs font-semibold text-stone-600 transition hover:bg-surface-subtle hover:text-basel-ink cursor-pointer"
					>
						<span>Überspringen</span>
						<span class="hidden text-xs font-normal text-stone-500 sm:inline">Esc</span>
					</button>

					<button
						type="submit"
						disabled={submitting || !consentAccepted || !hasRequiredInput}
						class="inline-flex min-h-10 items-center gap-2 rounded-xl bg-basel-ink px-5 text-xs font-semibold text-white shadow-2xs transition hover:bg-stone-800 active:scale-[0.99] disabled:opacity-40 cursor-pointer"
					>
						<span>{submitting ? 'Speichert…' : 'Speichern & Weiter'}</span>
						<span aria-hidden="true">→</span>
					</button>
				</div>
			</form>
		{:else}
			<!-- Empty State for Current Filter -->
			<div class="rounded-3xl border border-hairline bg-white p-8 text-center shadow-2xs">
				<p class="text-base font-bold text-basel-ink">Alle Karten in dieser Auswahl durch! 🎉</p>
				<p class="mt-1 text-xs text-stone-600">
					{#if oppositeStyleHint.count > 0 && oppositeStyleHint.oppositeStyle}
						Für deinen gewählten Stil sind hier alle Karten ausgefüllt – noch {oppositeStyleHint.count}
						{oppositeStyleHint.count === 1 ? 'Karte sucht' : 'Karten suchen'} eine
						{oppositeStyleHint.oppositeStyle === 'traditional' ? 'traditionelle' : 'moderne'} Form.
					{:else}
						Wechsle das Thema, probiere den «Prüfen»-Tab oder hole übersprungene Karten zurück.
					{/if}
				</p>
				<div class="mt-4 flex flex-wrap justify-center gap-2">
					{#if oppositeStyleHint.count > 0 && oppositeStyleHint.oppositeStyle}
						<button
							type="button"
							onclick={() => selectStyleChoice(oppositeStyleHint.oppositeStyle!)}
							class="rounded-xl bg-basel-ink px-4 py-2 text-xs font-semibold text-white hover:bg-stone-800 cursor-pointer"
						>
							Zu {oppositeStyleHint.oppositeStyle === 'traditional' ? 'Traditionell' : 'Modern'} wechseln ({oppositeStyleHint.count})
						</button>
					{/if}
					{#if Object.keys(skippedIds).length > 0}
						<button
							type="button"
							onclick={resetSkippedPrompts}
							class="rounded-xl border border-hairline bg-white px-4 py-2 text-xs font-semibold text-basel-ink hover:bg-surface-subtle cursor-pointer"
						>
							Übersprungene Karten wieder zeigen
						</button>
					{/if}
					{#if category !== 'all'}
						<button
							type="button"
							onclick={() => (category = 'all')}
							class="rounded-xl border border-hairline bg-white px-4 py-2 text-xs font-semibold text-basel-ink hover:bg-surface-subtle cursor-pointer"
						>
							Alle Themen anzeigen
						</button>
					{/if}
					<button
						type="button"
						onclick={() => selectTab('review')}
						class="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 cursor-pointer"
					>
						Zum «Prüfen»-Tab ({openReviewCount})
					</button>
				</div>
			</div>
		{/if}
	{:else}
		<!-- ================================================================== -->
		<!-- MODE 4: COMMUNITY REVIEW («PRÜFEN») 1-CLICK VERIFICATION           -->
		<!-- ================================================================== -->
		{#if currentReview}
			<div class="rounded-3xl border border-hairline bg-white shadow-[0_2px_14px_-4px_rgba(20,20,19,0.07)]">
				<div class="flex items-center justify-between gap-2 border-b border-hairline bg-paper/75 px-5 py-3">
					<span class="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
						<span>Prüfen</span>
						<span class="text-stone-300">·</span>
						<span class="font-medium text-stone-600">
							{currentReview.entryType === 'phrase' ? 'Satz' : 'Wort'}
						</span>
					</span>
					<span class="text-xs font-medium text-stone-600 tabular-nums">
						Noch {remainingReviews.length} · +{currentReview.upvotes} Stimmen
					</span>
				</div>

				<div class="space-y-4 p-5 sm:p-7">
					<div>
						<span class="block text-xs font-semibold uppercase tracking-wider text-stone-600">
							Hochdeutsch
						</span>
						<p class="mt-1 text-xl font-bold text-basel-ink sm:text-2xl">
							{currentReview.de}
						</p>
					</div>

					<div class="grid gap-3 sm:grid-cols-2">
						<div class="rounded-2xl border border-hairline bg-paper/70 p-3.5">
							<span class="block text-xs font-semibold uppercase tracking-wider text-stone-600">
								Modern · Baseldütsch
							</span>
							<p class="mt-1 text-base font-semibold text-basel-ink">
								{currentReview.bsModern || 'Fehlt noch'}
							</p>
							{#if currentReview.variantsModern && currentReview.variantsModern.length > 0}
								<p class="mt-1 text-xs text-stone-600">
									Auch: {currentReview.variantsModern.join(', ')}
								</p>
							{/if}
						</div>

						<div class="rounded-2xl border border-hairline bg-paper/70 p-3.5">
							<span class="block text-xs font-semibold uppercase tracking-wider text-basel-red">
								Traditionell · Baseldytsch
							</span>
							<p class="mt-1 text-base font-semibold text-basel-ink">
								{currentReview.bsTraditional || 'Fehlt noch'}
							</p>
							{#if currentReview.variantsTraditional && currentReview.variantsTraditional.length > 0}
								<p class="mt-1 text-xs text-stone-600">
									Auch: {currentReview.variantsTraditional.join(', ')}
								</p>
							{/if}
						</div>
					</div>

					{#if currentReview.notes}
						<p class="text-xs leading-relaxed text-stone-600">
							{currentReview.notes}
						</p>
					{/if}

					{#if errorMsg}
						<div
							class="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-800"
						>
							{errorMsg}
						</div>
					{/if}

					{#if reviewEditing}
						<form
							onsubmit={submitReviewCorrection}
							class="space-y-3 rounded-2xl border border-hairline bg-paper p-4"
						>
							<div class="flex flex-wrap items-center justify-between gap-2">
								<span class="text-xs font-semibold text-basel-ink">Verbesserung vorschlagen</span>
								<div class="inline-flex rounded-lg bg-white p-0.5 text-xs font-semibold border border-hairline">
									<button
										type="button"
										aria-pressed={reviewEditStyle === 'modern'}
										onclick={() => {
											reviewEditStyle = 'modern';
										}}
										class="rounded-md px-2.5 py-1 cursor-pointer {reviewEditStyle === 'modern'
											? 'bg-basel-ink text-white'
											: 'text-stone-600'}"
									>
										Modern
									</button>
									<button
										type="button"
										aria-pressed={reviewEditStyle === 'traditional'}
										onclick={() => {
											reviewEditStyle = 'traditional';
										}}
										class="rounded-md px-2.5 py-1 cursor-pointer {reviewEditStyle === 'traditional'
											? 'bg-basel-red text-white'
											: 'text-stone-600'}"
									>
										Traditionell
									</button>
								</div>
							</div>
							<input
								type="text"
								required
								aria-label="Neue Übersetzung"
								bind:value={drafts[reviewEditStyle]}
								class="w-full rounded-xl border border-hairline bg-white px-3.5 py-2.5 text-sm font-medium text-basel-ink focus:border-basel-ink focus:outline-none"
							/>
							<input
								type="text"
								aria-label="Begründung"
								bind:value={reviewEditNote}
								placeholder="Kurze Begründung (optional)"
								class="w-full rounded-xl border border-hairline bg-white px-3.5 py-2 text-xs text-basel-ink placeholder:text-stone-600 focus:border-basel-ink focus:outline-none"
							/>
							<label class="flex items-start gap-2.5 text-xs text-stone-700 cursor-pointer">
								<input
									type="checkbox"
									bind:checked={consentAccepted}
									onchange={(e) => savePreference(CONSENT_KEY, e.currentTarget.checked ? '1' : '0')}
									class="mt-0.5 h-4 w-4 shrink-0 rounded border-stone-300 accent-basel-ink"
								/>
								<span>Öffentlich unter CC BY-SA 4.0 freigeben (gilt für diese Sitzung)</span>
							</label>
							<div class="flex flex-wrap justify-end gap-2">
								<button
									type="button"
									onclick={() => (reviewEditing = false)}
									class="rounded-xl border border-hairline bg-white px-3 py-1.5 text-xs font-semibold text-stone-600 hover:bg-surface-subtle cursor-pointer"
								>
									Abbrechen
								</button>
								<button
									type="submit"
									disabled={submitting ||
										!consentAccepted ||
										!reviewEditValue.trim() ||
										reviewEditValue.trim() ===
											(reviewEditStyle === 'modern' ? currentReview.bsModern : currentReview.bsTraditional)}
									class="rounded-xl bg-basel-ink px-4 py-1.5 text-xs font-semibold text-white hover:bg-stone-800 disabled:opacity-40 cursor-pointer"
								>
									{submitting ? 'Sendet…' : 'Vorschlag senden'}
								</button>
							</div>
						</form>
					{/if}
				</div>

				{#if !reviewEditing}
					<div
						class="flex flex-col gap-2 rounded-b-3xl border-t border-hairline bg-paper px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
					>
						<div class="grid grid-cols-2 gap-2 sm:flex">
							<button
								type="button"
								onclick={skipCurrentReview}
								class="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-hairline bg-white px-3.5 text-xs font-semibold text-stone-600 transition hover:bg-surface-subtle hover:text-basel-ink cursor-pointer"
							>
								<span>Überspringen</span>
								<span class="hidden text-xs font-normal text-stone-500 sm:inline">Esc</span>
							</button>
							<button
								type="button"
								onclick={openReviewEdit}
								title="Verbesserung vorschlagen (Taste E)"
								class="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-hairline bg-white px-3.5 text-xs font-semibold text-basel-ink transition hover:bg-surface-subtle cursor-pointer"
							>
								<span>✎ Verbessern</span>
								<span class="hidden text-xs font-normal text-stone-500 sm:inline">E</span>
							</button>
						</div>

						<div class="grid gap-2 {currentReview.bsModern && currentReview.bsTraditional ? 'grid-cols-2' : 'grid-cols-1'} sm:flex">
							{#if currentReview.bsModern}
								<button
									class="inline-flex min-h-10 items-center justify-center rounded-xl bg-basel-ink px-3.5 text-xs font-semibold text-white shadow-2xs transition hover:bg-stone-800 cursor-pointer"
									type="button"
									disabled={submitting}
									onclick={() => approveCurrentReview('modern')}
								>
									Modern stimmt ✓
								</button>
							{/if}
							{#if currentReview.bsTraditional}
								<button
									class="action !min-h-10 !px-3.5 !text-xs"
									type="button"
									disabled={submitting}
									onclick={() => approveCurrentReview('traditional')}
								>
									Traditionell stimmt ✓
								</button>
							{/if}
						</div>
					</div>
				{/if}
			</div>
		{:else}
			<div class="rounded-3xl border border-hairline bg-white p-8 text-center shadow-2xs">
				<p class="text-base font-bold text-basel-ink">Alle Prüfkarten in dieser Runde angeschaut!</p>
				<p class="mt-1 text-xs text-stone-600">
					Merci für deine Hilfe – du kannst direkt bei «Wörter» oder «Sätze» weitermachen.
				</p>
				<div class="mt-4 flex justify-center gap-2">
					<button
						type="button"
						onclick={reloadDeck}
						class="rounded-xl border border-hairline bg-white px-4 py-2 text-xs font-semibold text-basel-ink hover:bg-surface-subtle cursor-pointer"
					>
						Neue Runde laden
					</button>
					<button
						type="button"
						onclick={() => selectTab('phrase')}
						class="rounded-xl bg-basel-ink px-4 py-2 text-xs font-semibold text-white hover:bg-stone-800 cursor-pointer"
					>
						Sätze übersetzen
					</button>
				</div>
			</div>
		{/if}
	{/if}

	<!-- Bottom CTA for custom words not in deck -->
	<div class="mt-6 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-stone-600">
		<span>Fehlt dir ein eigenes Basler Wort oder ein Spruch?</span>
		<a
			href="/?contribute=1"
			class="font-semibold text-basel-ink underline decoration-stone-300 underline-offset-2 transition hover:text-basel-red"
		>
			Eigenen Eintrag hinzufügen →
		</a>
	</div>

	<!-- Floating Toast -->
	{#if toastMsg}
		<div
			role="status"
			class="fixed bottom-20 left-1/2 z-40 -translate-x-1/2 rounded-full bg-basel-ink px-4 py-2 text-xs font-semibold text-white shadow-lg md:bottom-6"
		>
			{toastMsg}
		</div>
	{/if}
</section>
