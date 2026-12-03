<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import type { PageData } from './$types';
	import {
		LocalBrowserTranslator,
		type LocalEngineState
	} from '$lib/browser/localEngine';
	import { checkForSensitiveData } from '$lib/shared/pii';

	let { data }: { data: PageData } = $props();

	type Direction = 'de-to-bs' | 'bs-to-de';
	type Style = 'modern' | 'traditional';
	type Engine = 'server' | 'browser';

	// Translator state
	let direction = $state<Direction>('de-to-bs');
	let style = $state<Style>('modern');
	let engine = $state<Engine>('server');
	let inputText = $state('Ich spreche Baseldeutsch.');
	let translating = $state(false);
	let errorMessage = $state('');

	let result = $state<{
		translation: string;
		otherStyleTranslation?: string;
		grammarNotes: string;
		source: string;
		modelName?: string;
		matchedEntryId?: number;
		matchedGlossary?: PageData['entries'];
	} | null>(null);

	// Browser WebGPU/WASM worker state
	let localEngine: LocalBrowserTranslator | null = null;
	let localState = $state<LocalEngineState>('idle');
	let localDevice = $state<'webgpu' | 'wasm' | undefined>(undefined);
	let localProgress = $state<number | undefined>(undefined);
	let localStatusMessage = $state('');
	let hasWebGpu = $state(false);

	// Suggestion form state
	let showSuggestionForm = $state(false);
	let suggestionSourceText = $state('');
	let suggestionText = $state('');
	let suggestionNotes = $state('');
	let suggestionAuthor = $state('');
	let suggestionError = $state('');
	let suggestionSaved = $state(false);
	let suggestionSubmitting = $state(false);

	// Glossary & Community entries state
	let entriesOverride = $state<PageData['entries'] | null>(null);
	let countsOverride = $state<PageData['counts'] | null>(null);
	const entries = $derived(entriesOverride ?? data.entries);
	const counts = $derived(countsOverride ?? data.counts);
	let searchQuery = $state('');
	let activeTypeFilter = $state<'all' | 'phrase' | 'lexicon'>('all');
	let votedIds = $state<Record<number, 'up' | 'down'>>({});
	let flaggedIds = $state<Record<number, boolean>>({});
	let entrySubmittedNotice = $state('');
	let copied = $state(false);

	// New entry modal/form state
	let showNewEntryForm = $state(false);
	let newEntryType = $state<'phrase' | 'word' | 'idiom'>('phrase');
	let newDe = $state('');
	let newModern = $state('');
	let newTraditional = $state('');
	let newNotes = $state('');
	let newTags = $state('');
	let newAuthor = $state('');
	let licenseAccepted = $state(false);
	let newEntryError = $state('');
	let newEntrySubmitting = $state(false);

	const quickExamples = [
		'Ich spreche Baseldeutsch.',
		'Das Kind geht heute nicht in die Schule.',
		'Ich gehe schnell einkaufen, brauchst du noch etwas?',
		'Sollen wir mit der Fähre über den Rhein fahren?',
		'Kannst du bitte Brot, Butter und Käse mitbringen?'
	];

	onMount(() => {
		hasWebGpu = typeof navigator !== 'undefined' && 'gpu' in navigator;
		localEngine = new LocalBrowserTranslator({
			onStatus: (info) => {
				localState = info.state;
				if (info.device) localDevice = info.device;
				if (info.percent !== undefined) localProgress = info.percent;
				if (info.message) localStatusMessage = info.message;
			}
		});
		// Translate initial example immediately via glossary
		void runTranslate();
	});

	onDestroy(() => {
		localEngine?.destroy();
	});

	function swapDirection() {
		direction = direction === 'de-to-bs' ? 'bs-to-de' : 'de-to-bs';
		if (result?.translation) {
			inputText = result.translation;
		}
		result = null;
		showSuggestionForm = false;
	}

	async function runTranslate() {
		const trimmed = inputText.trim();
		if (!trimmed) return;

		translating = true;
		errorMessage = '';
		suggestionSaved = false;
		showSuggestionForm = false;

		try {
			if (engine === 'browser') {
				if (!localEngine) throw new Error('Browser-Engine nicht initialisiert.');
				const normInput = trimmed.toLowerCase();
				const matchedWords = entries
					.filter(
						(e) =>
							(e.entryType === 'word' || e.entryType === 'idiom') &&
							(normInput.includes(e.de.toLowerCase()) ||
								normInput.includes(e.bsModern.toLowerCase()) ||
								normInput.includes(e.bsTraditional.toLowerCase()))
					)
					.slice(0, 8)
					.map((e) => ({
						de: e.de,
						bsModern: e.bsModern,
						bsTraditional: e.bsTraditional
					}));
				const phraseExamples = entries
					.filter((e) => e.entryType === 'phrase')
					.slice(0, 4)
					.map((e) => ({
						de: e.de,
						bsModern: e.bsModern,
						bsTraditional: e.bsTraditional
					}));
				const localRes = await localEngine.translate({
					text: trimmed,
					direction,
					style,
					glossary: matchedWords,
					examples: phraseExamples
				});
				result = {
					translation: localRes.translation || '(keine Ausgabe erhalten)',
					grammarNotes: `100 % lokal auf deinem Gerät berechnet via ${localRes.device.toUpperCase()} (${localRes.modelId}). Kein Text hat deinen Browser verlassen.`,
					source: `browser-${localRes.device}`,
					modelName: localRes.modelId
				};
			} else {
				const res = await fetch('/api/translate', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ text: trimmed, direction, style })
				});
				const payload = await res.json();
				if (!res.ok) {
					throw new Error(payload.error ?? 'Übersetzung fehlgeschlagen.');
				}
				result = payload;
			}
		} catch (err) {
			errorMessage = err instanceof Error ? err.message : 'Unbekannter Fehler.';
		} finally {
			translating = false;
		}
	}

	async function copyTranslation() {
		if (!result?.translation) return;
		await navigator.clipboard.writeText(result.translation);
		copied = true;
		setTimeout(() => (copied = false), 1500);
	}

	async function submitSuggestion() {
		suggestionError = '';
		const src = (suggestionSourceText || inputText).trim();
		const prop = suggestionText.trim();
		if (!src || !prop) return;

		const pii = checkForSensitiveData(src, prop, suggestionNotes);
		if (!pii.ok) {
			suggestionError = `Datenschutz-Schutz: ${pii.reasons.join(' · ')}. Bitte anonymisiere den Satz zuerst.`;
			return;
		}

		suggestionSubmitting = true;
		try {
			const res = await fetch('/api/suggestions', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					entryId: result?.matchedEntryId ?? null,
					sourceText: src,
					direction,
					dialectStyle: style,
					proposedTranslation: prop,
					notes: suggestionNotes,
					authorName: suggestionAuthor || 'Anonym'
				})
			});
			const payload = await res.json();
			if (!res.ok) {
				suggestionError = payload.error ?? 'Vorschlag konnte nicht gespeichert werden.';
				return;
			}
			suggestionSaved = true;
			suggestionSourceText = '';
			suggestionText = '';
			suggestionNotes = '';
			showSuggestionForm = false;
		} finally {
			suggestionSubmitting = false;
		}
	}

	async function handleFlag(id: number) {
		if (flaggedIds[id]) return;
		flaggedIds = { ...flaggedIds, [id]: true };
		const res = await fetch(`/api/entries/${id}/flag`, { method: 'POST' });
		if (res.ok) {
			const payload = await res.json();
			if (payload.hidden) {
				entriesOverride = entries.filter((e) => e.id !== id);
			}
		}
	}

	async function refreshEntries(query = searchQuery, type = activeTypeFilter) {
		const params = new URLSearchParams();
		if (query.trim()) params.set('q', query.trim());
		if (type !== 'all') params.set('type', type);
		const qs = params.toString();
		const res = await fetch(qs ? `/api/entries?${qs}` : '/api/entries');
		if (res.ok) {
			const payload = await res.json();
			entriesOverride = payload.entries;
			if (payload.counts) countsOverride = payload.counts;
		}
	}

	async function handleVote(id: number, vote: 'up' | 'down') {
		if (votedIds[id]) return;
		votedIds = { ...votedIds, [id]: vote };
		const res = await fetch(`/api/entries/${id}/vote`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ vote })
		});
		if (res.ok) {
			const { entry } = await res.json();
			entriesOverride = entries.map((e) => (e.id === id ? entry : e));
		}
	}

	async function submitNewEntry(e: SubmitEvent) {
		e.preventDefault();
		newEntryError = '';
		entrySubmittedNotice = '';

		const pii = checkForSensitiveData(newDe, newModern, newTraditional, newNotes);
		if (!pii.ok) {
			newEntryError = `Datenschutz-Schutz: ${pii.reasons.join(' · ')}. Bitte entferne persönliche Daten.`;
			return;
		}

		newEntrySubmitting = true;
		try {
			const res = await fetch('/api/entries', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					entryType: newEntryType,
					de: newDe,
					bsModern: newModern,
					bsTraditional: newTraditional,
					notes: newNotes,
					authorName: newAuthor || 'Community',
					grammarTags: newTags
						.split(',')
						.map((t) => t.trim())
						.filter(Boolean),
					licenseAccepted
				})
			});
			const payload = await res.json();
			if (!res.ok) {
				newEntryError = payload.error ?? 'Speichern fehlgeschlagen.';
				return;
			}
			if (payload.pending) {
				entrySubmittedNotice =
					'Merci vilmol! Dein Beitrag wurde gespeichert und erscheint im Glossar, sobald er kurz auf Datenschutz geprüft wurde.';
			} else {
				entriesOverride = [payload.entry, ...entries];
				entrySubmittedNotice = 'Merci vilmol! Dein Beitrag ist jetzt live im Community-Glossar.';
			}
			newDe = '';
			newModern = '';
			newTraditional = '';
			newNotes = '';
			newTags = '';
			licenseAccepted = false;
			showNewEntryForm = false;
		} finally {
			newEntrySubmitting = false;
		}
	}

	function sourceBadge(source: string): string {
		switch (source) {
			case 'community-exact':
				return 'Geprüfter Community-Eintrag';
			case 'server-llm':
				return 'Server-KI + Community-Glossar';
			case 'browser-webgpu':
				return '100 % Lokal im Browser (WebGPU)';
			case 'browser-wasm':
				return '100 % Lokal im Browser (WASM)';
			default:
				return 'Basisregeln + Glossar-Vorschau';
		}
	}
</script>

<!-- Hero & Translator -->
<section id="uebersetzer" class="mx-auto max-w-5xl px-4 pb-12 pt-8 sm:px-6 sm:pt-12">
	<div class="mb-8 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
		<div>
			<div class="mb-2 inline-flex items-center gap-2 rounded-full border border-stone-200 bg-white px-3 py-1 text-xs font-medium text-stone-600 shadow-2xs">
				<span class="h-2 w-2 rounded-full bg-basel-red"></span>
				Open-Source Community-Projekt für Basel
			</div>
			<h1 class="text-3xl font-extrabold tracking-tight text-stone-900 sm:text-4xl">
				Baslerdütsch &amp; Baseldytsch
			</h1>
			<p class="mt-2 max-w-2xl text-sm text-stone-600 sm:text-base">
				Übersetze zwischen Hochdeutsch, <strong>modernem Baslerdütsch</strong> und
				<strong>traditionellem Baseldytsch</strong> — offen bewertet von der Community, optional direkt
				in deinem Browser.
			</p>
		</div>

		<div class="flex flex-wrap items-center gap-2 text-xs text-stone-500">
			<span
				class="rounded-full bg-stone-200/70 px-2.5 py-1 font-medium text-stone-700"
				title="{counts.phrases} Sätze · {counts.words + counts.idioms} Wörter & Ausdrücke"
			>
				{counts.total} Einträge
			</span>
			<span class="rounded-full bg-stone-200/70 px-2.5 py-1 font-medium text-stone-700">
				DB: {data.dbStatus === 'postgresql' ? 'PostgreSQL' : 'Lokal (Demo)'}
			</span>
		</div>
	</div>

	<!-- Translator Card -->
	<div class="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
		<!-- Controls Bar -->
		<div class="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 bg-stone-50/70 px-4 py-3 sm:px-5">
			<!-- Direction -->
			<div class="flex items-center gap-2">
				<span class="text-sm font-semibold text-stone-800">
					{direction === 'de-to-bs' ? 'Hochdeutsch' : 'Basler Mundart'}
				</span>
				<button
					type="button"
					onclick={swapDirection}
					class="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-700 shadow-2xs hover:bg-stone-100 transition cursor-pointer"
					title="Richtung tauschen"
					aria-label="Übersetzungsrichtung tauschen"
				>
					⇄
				</button>
				<span class="text-sm font-semibold text-stone-800">
					{direction === 'de-to-bs' ? 'Basler Mundart' : 'Hochdeutsch'}
				</span>
			</div>

			<!-- Dialect Style Toggle -->
			{#if direction === 'de-to-bs'}
				<div class="inline-flex rounded-xl border border-stone-200 bg-white p-0.5 text-xs font-medium shadow-2xs">
					<button
						type="button"
						onclick={() => {
							style = 'modern';
							if (inputText.trim()) void runTranslate();
						}}
						class="rounded-lg px-3 py-1.5 transition cursor-pointer {style === 'modern'
							? 'bg-stone-900 text-white'
							: 'text-stone-600 hover:text-stone-900'}"
					>
						Modernes Baslerdütsch
					</button>
					<button
						type="button"
						onclick={() => {
							style = 'traditional';
							if (inputText.trim()) void runTranslate();
						}}
						class="rounded-lg px-3 py-1.5 transition cursor-pointer {style === 'traditional'
							? 'bg-basel-red text-white'
							: 'text-stone-600 hover:text-stone-900'}"
					>
						Traditionelles Baseldytsch
					</button>
				</div>
			{/if}

			<!-- Engine Selector -->
			<div class="inline-flex rounded-xl border border-stone-200 bg-white p-0.5 text-xs font-medium shadow-2xs">
				<button
					type="button"
					onclick={() => (engine = 'server')}
					class="rounded-lg px-2.5 py-1.5 transition cursor-pointer {engine === 'server'
						? 'bg-stone-900 text-white'
						: 'text-stone-600 hover:text-stone-900'}"
				>
					Glossar / API
				</button>
				<button
					type="button"
					onclick={() => (engine = 'browser')}
					class="rounded-lg px-2.5 py-1.5 transition cursor-pointer {engine === 'browser'
						? 'bg-emerald-700 text-white'
						: 'text-stone-600 hover:text-stone-900'}"
					title="Läuft direkt auf deinem Gerät per WebGPU/WASM (Transformers.js)"
				>
					Im Browser ({hasWebGpu ? 'WebGPU' : 'WASM'})
				</button>
			</div>
		</div>

		<!-- Local Browser Model Status Banner -->
		{#if engine === 'browser'}
			<div class="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-100 bg-emerald-50/70 px-4 py-2.5 text-xs text-emerald-900 sm:px-5">
				<div>
					<strong>100 % Lokal im Browser:</strong> Das quantisierte ONNX-Modell läuft per
					<strong>{localDevice ? localDevice.toUpperCase() : hasWebGpu ? 'WebGPU' : 'WASM'}</strong>
					direkt auf deinem Gerät (beim ersten Start einmaliger Download in den Browser-Cache).
					{#if localStatusMessage}
						<span class="ml-1 font-medium">· {localStatusMessage}</span>
					{/if}
				</div>
				{#if localState === 'idle'}
					<button
						type="button"
						onclick={() => localEngine?.preload()}
						class="rounded-lg bg-emerald-700 px-2.5 py-1 font-semibold text-white hover:bg-emerald-800 transition cursor-pointer"
					>
						Modell jetzt vorladen
					</button>
				{:else if localState === 'loading' && localProgress !== undefined}
					<div class="w-32 overflow-hidden rounded-full bg-emerald-200 h-2">
						<div class="h-full bg-emerald-700 transition-all" style="width: {localProgress}%"></div>
					</div>
				{/if}
			</div>
		{/if}

		<!-- Dual Pane Input / Output -->
		<div class="grid divide-y divide-stone-200 md:grid-cols-2 md:divide-x md:divide-y-0">
			<!-- Input -->
			<div class="flex flex-col p-4 sm:p-5">
				<label for="source-input" class="mb-2 text-xs font-semibold uppercase tracking-wider text-stone-400">
					{direction === 'de-to-bs' ? 'Hochdeutsch eingeben' : 'Baslerdütsch / Baseldytsch eingeben'}
				</label>
				<textarea
					id="source-input"
					bind:value={inputText}
					rows="5"
					placeholder={direction === 'de-to-bs'
						? 'Schreib einen Satz auf Hochdeutsch...'
						: 'Schryb e Satz uf Baslerdütsch oder Baseldytsch...'}
					onkeydown={(e) => {
						if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
							void runTranslate();
						}
					}}
					class="w-full flex-1 resize-none border-0 bg-transparent text-lg text-stone-900 placeholder:text-stone-400 focus:outline-none"
				></textarea>

				<div class="mt-3 flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-stone-100">
					<span class="text-xs text-stone-400">{inputText.length} / 2000 · ⌘/Ctrl + Enter</span>
					<button
						type="button"
						disabled={translating || !inputText.trim()}
						onclick={runTranslate}
						class="inline-flex items-center gap-2 rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-stone-800 disabled:opacity-40 transition cursor-pointer"
					>
						{translating ? 'Übersetze...' : 'Übersetzen'}
					</button>
				</div>
			</div>

			<!-- Output -->
			<div class="flex flex-col bg-stone-50/40 p-4 sm:p-5">
				<div class="mb-2 flex items-center justify-between gap-2">
					<span class="text-xs font-semibold uppercase tracking-wider text-stone-400">
						{#if direction === 'bs-to-de'}
							Schweizer Standarddeutsch
						{:else if style === 'traditional'}
							Traditionelles Baseldytsch
						{:else}
							Modernes Baslerdütsch
						{/if}
					</span>
					{#if result}
						<span class="rounded-full bg-stone-200/80 px-2.5 py-0.5 text-[11px] font-medium text-stone-700">
							{sourceBadge(result.source)}
						</span>
					{/if}
				</div>

				<div class="flex-1">
					{#if errorMessage}
						<div class="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
							{errorMessage}
						</div>
					{:else if translating}
						<div class="animate-pulse space-y-2 py-2">
							<div class="h-5 w-3/4 rounded bg-stone-200"></div>
							<div class="h-5 w-1/2 rounded bg-stone-200"></div>
						</div>
					{:else if result}
						<p class="text-lg font-medium text-stone-900 leading-relaxed whitespace-pre-wrap">
							{result.translation}
						</p>

						{#if result.otherStyleTranslation}
							<div class="mt-4 rounded-xl border border-stone-200/80 bg-white p-3">
								<div class="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
									Zum Vergleich · {style === 'traditional' ? 'Modernes Baslerdütsch' : 'Traditionelles Baseldytsch'}
								</div>
								<p class="mt-1 text-sm text-stone-800">{result.otherStyleTranslation}</p>
							</div>
						{/if}

						{#if result.grammarNotes}
							<div class="mt-3 rounded-xl bg-amber-50/80 border border-amber-200/60 p-3 text-xs text-amber-950 leading-relaxed">
								<strong class="font-semibold">Mundart-Hinweis:</strong>
								{result.grammarNotes}
							</div>
						{/if}

						{#if result.matchedGlossary && result.matchedGlossary.length > 0}
							<div class="mt-3 flex flex-wrap items-center gap-1.5">
								<span class="text-[11px] font-semibold uppercase tracking-wider text-stone-400 mr-1">
									Glossar:
								</span>
								{#each result.matchedGlossary.slice(0, 6) as term (term.id)}
									<span
										class="rounded-full border border-stone-200 bg-white px-2.5 py-0.5 text-[11px] text-stone-700"
										title={term.notes || `${term.de} → ${term.bsModern} / ${term.bsTraditional}`}
									>
										<span class="text-stone-400">{term.de}</span>
										→
										<strong class="font-semibold text-stone-900">
											{style === 'traditional' ? term.bsTraditional : term.bsModern}
										</strong>
									</span>
								{/each}
							</div>
						{/if}
					{:else}
						<p class="text-sm text-stone-400">Deine Übersetzung erscheint hier.</p>
					{/if}
				</div>

				{#if result}
					<div class="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-stone-200/70 pt-3">
						<button
							type="button"
							onclick={() => {
								showSuggestionForm = !showSuggestionForm;
								suggestionError = '';
								if (!suggestionSourceText) suggestionSourceText = inputText.trim();
								if (!suggestionText) suggestionText = result?.translation ?? '';
							}}
							class="text-xs font-medium text-stone-600 hover:text-basel-red transition cursor-pointer"
						>
							✎ Verbesserung vorschlagen
						</button>

						<button
							type="button"
							onclick={copyTranslation}
							class="rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100 transition cursor-pointer"
						>
							{copied ? 'Kopiert ✓' : 'Kopieren'}
						</button>
					</div>
				{/if}

				{#if suggestionSaved}
					<div class="mt-3 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-900">
						Merci vilmol! Dein Vorschlag wurde privat zur Prüfung eingereicht und verbessert nach Freigabe das Glossar &amp; die KI.
					</div>
				{/if}

				{#if showSuggestionForm}
					<div class="mt-3 space-y-2 rounded-xl border border-stone-200 bg-white p-3">
						<div class="text-xs font-semibold text-stone-800">
							Wie würdest du das auf {style === 'traditional' ? 'traditionellem Baseldytsch' : 'modernem Baslerdütsch'} sagen?
						</div>
						<p class="text-[11px] text-stone-500">
							Bitte nur allgemeine Sätze ohne Namen, Telefonnummern oder private Daten einreichen (max. 240 Zeichen).
						</p>
						{#if suggestionError}
							<div class="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-800">
								{suggestionError}
							</div>
						{/if}
						<input
							type="text"
							bind:value={suggestionSourceText}
							placeholder="Ausgangssatz (kannst du hier kürzen/anonymisieren)..."
							class="w-full rounded-lg border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs focus:border-stone-400 focus:bg-white focus:outline-none"
						/>
						<input
							type="text"
							bind:value={suggestionText}
							placeholder="Dein Vorschlag..."
							class="w-full rounded-lg border border-stone-200 px-3 py-1.5 text-sm focus:border-stone-400 focus:outline-none"
						/>
						<div class="grid gap-2 sm:grid-cols-2">
							<input
								type="text"
								bind:value={suggestionNotes}
								placeholder="Kurzer Hinweis (optional)"
								class="rounded-lg border border-stone-200 px-3 py-1.5 text-xs focus:border-stone-400 focus:outline-none"
							/>
							<input
								type="text"
								bind:value={suggestionAuthor}
								placeholder="Dein Name / Handle (optional)"
								class="rounded-lg border border-stone-200 px-3 py-1.5 text-xs focus:border-stone-400 focus:outline-none"
							/>
						</div>
						<div class="flex justify-end gap-2">
							<button
								type="button"
								onclick={() => (showSuggestionForm = false)}
								class="rounded-lg px-2.5 py-1 text-xs text-stone-500 hover:text-stone-800 cursor-pointer"
							>
								Abbrechen
							</button>
							<button
								type="button"
								disabled={suggestionSubmitting || !suggestionText.trim()}
								onclick={submitSuggestion}
								class="rounded-lg bg-basel-red px-3 py-1 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-40 cursor-pointer"
							>
								{suggestionSubmitting ? 'Speichere...' : 'Vorschlag senden'}
							</button>
						</div>
					</div>
				{/if}
			</div>
		</div>
	</div>

	<!-- Quick Examples -->
	<div class="mt-4 flex flex-wrap items-center gap-2">
		<span class="text-xs font-medium text-stone-500">Ausprobieren:</span>
		{#each quickExamples as ex}
			<button
				type="button"
				onclick={() => {
					direction = 'de-to-bs';
					inputText = ex;
					void runTranslate();
				}}
				class="rounded-full border border-stone-200 bg-white px-3 py-1 text-xs text-stone-700 hover:border-stone-400 hover:bg-stone-50 transition cursor-pointer"
			>
				{ex}
			</button>
		{/each}
	</div>
</section>

<!-- Community Glossary & Voting -->
<section id="glossar" class="border-t border-stone-200 bg-white py-12">
	<div class="mx-auto max-w-5xl px-4 sm:px-6">
		<div class="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
			<div>
				<h2 class="text-2xl font-bold tracking-tight text-stone-900">Community-Glossar</h2>
				<p class="mt-1 text-sm text-stone-600">
					Bewerte Einträge oder füge neue Sätze hinzu — jeder geprüfte Eintrag verbessert das offene
					Dataset (<a href="/api/export?format=jsonl" class="underline hover:text-stone-900">CC BY-SA 4.0</a>)
					für zukünftige Übersetzungs- und Sprachmodelle (STT/TTS).
				</p>
			</div>

			<button
				type="button"
				onclick={() => (showNewEntryForm = !showNewEntryForm)}
				class="inline-flex items-center justify-center rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-stone-800 transition cursor-pointer"
			>
				{showNewEntryForm ? 'Formular schliessen' : '+ Neuen Eintrag beitragen'}
			</button>
		</div>

		<!-- New Entry Submitted Notice -->
		{#if entrySubmittedNotice}
			<div class="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
				{entrySubmittedNotice}
			</div>
		{/if}

		<!-- New Entry Form -->
		{#if showNewEntryForm}
			<form
				onsubmit={submitNewEntry}
				class="mb-8 space-y-4 rounded-2xl border border-stone-200 bg-stone-50 p-5"
			>
				<div class="flex flex-wrap items-center justify-between gap-2">
					<h3 class="text-base font-bold text-stone-900">Neuen Community-Eintrag hinzufügen</h3>
					<div class="inline-flex rounded-xl border border-stone-200 bg-white p-0.5 text-xs font-medium">
						<button
							type="button"
							onclick={() => (newEntryType = 'phrase')}
							class="rounded-lg px-2.5 py-1 transition cursor-pointer {newEntryType === 'phrase'
								? 'bg-stone-900 text-white'
								: 'text-stone-600 hover:text-stone-900'}"
						>
							Satz
						</button>
						<button
							type="button"
							onclick={() => (newEntryType = 'word')}
							class="rounded-lg px-2.5 py-1 transition cursor-pointer {newEntryType === 'word'
								? 'bg-stone-900 text-white'
								: 'text-stone-600 hover:text-stone-900'}"
						>
							Wort / Begriff
						</button>
						<button
							type="button"
							onclick={() => (newEntryType = 'idiom')}
							class="rounded-lg px-2.5 py-1 transition cursor-pointer {newEntryType === 'idiom'
								? 'bg-stone-900 text-white'
								: 'text-stone-600 hover:text-stone-900'}"
						>
							Redewendung
						</button>
					</div>
				</div>

				{#if newEntryError}
					<div class="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
						{newEntryError}
					</div>
				{/if}

				<div class="grid gap-3 md:grid-cols-3">
					<div>
						<label for="new-de" class="mb-1 block text-xs font-semibold text-stone-700">Hochdeutsch *</label>
						<input
							id="new-de"
							type="text"
							required
							bind:value={newDe}
							placeholder={newEntryType === 'word' ? 'z. B. Regenschirm' : 'z. B. Ich gehe kurz einkaufen.'}
							class="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm focus:border-stone-400 focus:outline-none"
						/>
					</div>
					<div>
						<label for="new-modern" class="mb-1 block text-xs font-semibold text-stone-700">
							Modernes Baslerdütsch *
						</label>
						<input
							id="new-modern"
							type="text"
							required
							bind:value={newModern}
							placeholder={newEntryType === 'word' ? 'z. B. Schirm' : 'z. B. Ich gang schnäll go poschte.'}
							class="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm focus:border-stone-400 focus:outline-none"
						/>
					</div>
					<div>
						<label for="new-trad" class="mb-1 block text-xs font-semibold text-stone-700">
							Traditionelles Baseldytsch *
						</label>
						<input
							id="new-trad"
							type="text"
							required
							bind:value={newTraditional}
							placeholder={newEntryType === 'word' ? 'z. B. Baaräbli' : 'z. B. Ych gang schnäll go poschte.'}
							class="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm focus:border-stone-400 focus:outline-none"
						/>
					</div>
				</div>

				<div class="grid gap-3 md:grid-cols-3">
					<div class="md:col-span-2">
						<label for="new-notes" class="mb-1 block text-xs font-semibold text-stone-700">
							Grammatik- oder Mundart-Hinweis (optional)
						</label>
						<input
							id="new-notes"
							type="text"
							bind:value={newNotes}
							placeholder="z. B. «poschte» = einkaufen, typisch schweizerdeutsch/baslerisch"
							class="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm focus:border-stone-400 focus:outline-none"
						/>
					</div>
					<div>
						<label for="new-author" class="mb-1 block text-xs font-semibold text-stone-700">
							Dein Name / Handle (optional)
						</label>
						<input
							id="new-author"
							type="text"
							bind:value={newAuthor}
							placeholder="Community"
							class="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm focus:border-stone-400 focus:outline-none"
						/>
					</div>
				</div>

				<div>
					<label for="new-tags" class="mb-1 block text-xs font-semibold text-stone-700">
						Grammatik-Tags (kommagetrennt, optional)
					</label>
					<input
						id="new-tags"
						type="text"
						bind:value={newTags}
						placeholder="entrundung, k-anlaut, lexik"
						class="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm focus:border-stone-400 focus:outline-none"
					/>
				</div>

				<label class="flex items-start gap-2.5 text-xs text-stone-700 cursor-pointer">
					<input type="checkbox" bind:checked={licenseAccepted} class="mt-0.5 rounded border-stone-300" />
					<span>
						Ich bestätige, dass ich diesen Beitrag selbst formuliert habe (nicht aus einem urheberrechtlich
						geschützten Wörterbuch kopiert) und der offenen Lizenz <strong>CC BY-SA 4.0</strong> zustimme.
					</span>
				</label>

				<div class="flex justify-end">
					<button
						type="submit"
						disabled={newEntrySubmitting}
						class="rounded-xl bg-basel-red px-5 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-40 transition cursor-pointer"
					>
						{newEntrySubmitting ? 'Wird gespeichert...' : 'Eintrag veröffentlichen'}
					</button>
				</div>
			</form>
		{/if}

		<!-- Filter Tabs & Search Bar -->
		<div class="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center">
			<div class="inline-flex shrink-0 rounded-xl border border-stone-200 bg-stone-50 p-0.5 text-xs font-medium">
				<button
					type="button"
					onclick={() => {
						activeTypeFilter = 'all';
						void refreshEntries(searchQuery, 'all');
					}}
					class="rounded-lg px-3 py-1.5 transition cursor-pointer {activeTypeFilter === 'all'
						? 'bg-stone-900 text-white'
						: 'text-stone-600 hover:text-stone-900'}"
				>
					Alle ({counts.total})
				</button>
				<button
					type="button"
					onclick={() => {
						activeTypeFilter = 'phrase';
						void refreshEntries(searchQuery, 'phrase');
					}}
					class="rounded-lg px-3 py-1.5 transition cursor-pointer {activeTypeFilter === 'phrase'
						? 'bg-stone-900 text-white'
						: 'text-stone-600 hover:text-stone-900'}"
				>
					Sätze ({counts.phrases})
				</button>
				<button
					type="button"
					onclick={() => {
						activeTypeFilter = 'lexicon';
						void refreshEntries(searchQuery, 'lexicon');
					}}
					class="rounded-lg px-3 py-1.5 transition cursor-pointer {activeTypeFilter === 'lexicon'
						? 'bg-stone-900 text-white'
						: 'text-stone-600 hover:text-stone-900'}"
				>
					Wörter &amp; Ausdrücke ({counts.words + counts.idioms})
				</button>
			</div>

			<input
				type="search"
				bind:value={searchQuery}
				oninput={() => void refreshEntries()}
				placeholder="Im Glossar suchen (Hochdeutsch, Baslerdütsch, Baseldytsch, Quelle)..."
				class="w-full rounded-xl border border-stone-200 bg-stone-50 px-4 py-2 text-sm focus:border-stone-400 focus:bg-white focus:outline-none"
			/>
		</div>

		<!-- Entries List -->
		<div class="space-y-3">
			{#each entries as entry (entry.id)}
				<article class="rounded-2xl border border-stone-200 bg-white p-4 shadow-2xs transition hover:border-stone-300">
					<div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
						<div class="grid flex-1 gap-3 sm:grid-cols-3">
							<div>
								<div class="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-stone-400">
									<span>Hochdeutsch</span>
									{#if entry.entryType === 'word'}
										<span class="rounded bg-stone-100 px-1.5 py-0.2 text-[10px] font-medium normal-case text-stone-500">
											Wort
										</span>
									{:else if entry.entryType === 'idiom'}
										<span class="rounded bg-amber-50 px-1.5 py-0.2 text-[10px] font-medium normal-case text-amber-700">
											Ausdruck
										</span>
									{/if}
								</div>
								<div class="mt-0.5 text-sm font-medium text-stone-900">{entry.de}</div>
							</div>
							<div>
								<div class="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
									Modernes Baslerdütsch
								</div>
								<div class="mt-0.5 text-sm font-medium text-stone-900">{entry.bsModern}</div>
							</div>
							<div>
								<div class="text-[11px] font-semibold uppercase tracking-wider text-basel-red/80">
									Traditionelles Baseldytsch
								</div>
								<div class="mt-0.5 text-sm font-medium text-stone-900">{entry.bsTraditional}</div>
							</div>
						</div>

						<!-- Voting & Flag -->
						<div class="flex items-center gap-1.5 self-end sm:self-start">
							{#if entry.status === 'verified'}
								<span
									class="rounded-md bg-emerald-50 border border-emerald-200 px-2 py-1 text-[11px] font-semibold text-emerald-800"
									title="Von der Community verifiziert"
								>
									✓
								</span>
							{:else}
								<span
									class="rounded-md bg-amber-50 border border-amber-200 px-2 py-1 text-[11px] font-medium text-amber-800"
									title="In Community-Abstimmung (ab 3 Upvotes verifiziert)"
								>
									Abstimmung
								</span>
							{/if}
							<button
								type="button"
								disabled={Boolean(votedIds[entry.id])}
								onclick={() => handleVote(entry.id, 'up')}
								class="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition cursor-pointer {votedIds[entry.id] === 'up'
									? 'border-emerald-300 bg-emerald-50 text-emerald-800'
									: 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-50'}"
								title="Passt super!"
							>
								▲ {entry.upvotes}
							</button>
							<button
								type="button"
								disabled={Boolean(votedIds[entry.id])}
								onclick={() => handleVote(entry.id, 'down')}
								class="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition cursor-pointer {votedIds[entry.id] === 'down'
									? 'border-rose-300 bg-rose-50 text-rose-800'
									: 'border-stone-200 bg-white text-stone-500 hover:bg-stone-50 disabled:opacity-50'}"
								title="Verbesserungsbedarf"
							>
								▼ {entry.downvotes}
							</button>
							<button
								type="button"
								disabled={Boolean(flaggedIds[entry.id])}
								onclick={() => handleFlag(entry.id)}
								class="inline-flex items-center rounded-lg border border-stone-200 bg-white px-2 py-1 text-xs text-stone-400 hover:border-rose-200 hover:text-rose-600 disabled:opacity-40 transition cursor-pointer"
								title="Datenschutzproblem oder Spam melden"
								aria-label="Eintrag melden"
							>
								⚑
							</button>
						</div>
					</div>

					{#if entry.notes || entry.grammarTags.length > 0 || entry.sourceUrl}
						<div class="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-2.5 text-xs text-stone-500">
							<div class="flex flex-wrap items-center gap-x-2 gap-y-1">
								{#if entry.notes}
									<span>{entry.notes}</span>
								{/if}
								{#if entry.sourceUrl}
									<a
										href={entry.sourceUrl}
										target="_blank"
										rel="noopener noreferrer"
										class="inline-flex items-center gap-1 rounded-md bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-stone-600 underline decoration-stone-300 hover:text-stone-900"
									>
										Quelle: {entry.sourceName} ({entry.sourceLicense}) ↗
									</a>
								{/if}
							</div>
							<div class="flex flex-wrap gap-1.5">
								{#each entry.grammarTags as tag}
									<span class="rounded-md bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-stone-600">
										#{tag}
									</span>
								{/each}
							</div>
						</div>
					{/if}
				</article>
			{:else}
				<div class="rounded-2xl border border-dashed border-stone-300 p-8 text-center text-sm text-stone-500">
					Keine passenden Einträge gefunden. Trag den ersten Eintrag gleich oben ein!
				</div>
			{/each}
		</div>
	</div>
</section>
