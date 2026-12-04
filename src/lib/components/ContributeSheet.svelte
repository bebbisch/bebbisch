<script lang="ts">
	import { tick } from 'svelte';
	import { checkForSensitiveData } from '$lib/shared/pii';
	import {
		getUniqueVariants,
		type DialectStyle,
		type GlossaryLikeEntry,
		type TranslationDirection
	} from '$lib/shared/offlineTranslator';

	const CONSENT_STORAGE_KEY = 'bebbisch:train-consent:v1';

	export type SheetMode = 'correction' | 'variant' | 'entry';

	export interface SheetContext {
		mode: SheetMode;
		direction?: TranslationDirection;
		style?: DialectStyle;
		sourceText?: string;
		currentTranslation?: string;
		entry?: GlossaryLikeEntry | null;
		prefillDe?: string;
		prefillModern?: string;
		prefillTraditional?: string;
		fromAiCorrection?: boolean;
	}

	let {
		open = $bindable(false),
		context,
		onEntryCreated,
		onSaved
	}: {
		open: boolean;
		context: SheetContext;
		onEntryCreated?: (entry: GlossaryLikeEntry, pending: boolean) => void;
		onSaved?: (message: string) => void;
	} = $props();

	let mode = $state<SheetMode>('correction');
	let direction = $state<TranslationDirection>('de-to-bs');
	let style = $state<DialectStyle>('modern');

	// Correction / Variant fields
	let sourceText = $state('');
	let currentText = $state('');
	let proposedText = $state('');
	let noteText = $state('');
	let authorName = $state('');
	let showOptional = $state(false);

	// New Entry fields
	let entryType = $state<'word' | 'phrase' | 'idiom'>('word');
	let newDe = $state('');
	let newModern = $state('');
	let newTraditional = $state('');
	let variantDraftModern = $state('');
	let variantDraftTrad = $state('');
	let variantsModern = $state<string[]>([]);
	let variantsTraditional = $state<string[]>([]);
	let licenseAccepted = $state(false);

	let submitting = $state(false);
	let errorMsg = $state('');

	// Hydrate fields whenever the sheet opens or context changes (never read local $state here!)
	$effect(() => {
		if (!open) return;
		const initialMode = context.mode;
		const initialDirection = context.direction ?? 'de-to-bs';
		const initialStyle = context.style ?? 'modern';

		mode = initialMode;
		direction = initialDirection;
		style = initialStyle;
		errorMsg = '';
		submitting = false;
		showOptional = false;

		if (context.entry) {
			sourceText = context.entry.de;
			const initialCurrent =
				initialStyle === 'traditional' ? context.entry.bsTraditional : context.entry.bsModern;
			currentText = initialCurrent;
			proposedText = initialMode === 'variant' ? '' : initialCurrent;
		} else {
			const initialCurrent = (context.currentTranslation ?? '').trim();
			sourceText = (context.sourceText ?? '').trim();
			currentText = initialCurrent;
			proposedText = initialMode === 'variant' ? '' : initialCurrent;
		}
		noteText = '';

		let focusTargetId = 'sheet-proposal';
		if (initialMode === 'entry') {
			const initialDe = (context.prefillDe ?? context.sourceText ?? '').trim();
			newDe = initialDe;
			newModern = (context.prefillModern ?? '').trim();
			newTraditional = (context.prefillTraditional ?? '').trim();
			variantsModern = [];
			variantsTraditional = [];
			variantDraftModern = '';
			variantDraftTrad = '';
			entryType = initialDe.includes(' ') ? 'phrase' : 'word';
			let savedConsent = false;
			try {
				savedConsent = localStorage.getItem(CONSENT_STORAGE_KEY) === '1';
			} catch {
				savedConsent = false;
			}
			licenseAccepted = savedConsent;
			focusTargetId = initialDe ? 'entry-mod' : 'entry-de';
		}

		void tick().then(() => {
			if (typeof window !== 'undefined' && window.innerWidth >= 640) {
				document.getElementById(focusTargetId)?.focus();
			}
		});
	});

	const existingVariants = $derived.by(() => {
		if (!context.entry) return [];
		return style === 'traditional'
			? getUniqueVariants(context.entry.bsTraditional, context.entry.variantsTraditional)
			: getUniqueVariants(context.entry.bsModern, context.entry.variantsModern);
	});

	function close() {
		open = false;
	}

	function handleKeydown(e: KeyboardEvent) {
		if (open && e.key === 'Escape') {
			close();
		}
	}

	function addVariantChip(target: 'modern' | 'traditional') {
		const raw = (target === 'modern' ? variantDraftModern : variantDraftTrad).trim();
		if (!raw) return;
		if (target === 'modern') {
			if (!variantsModern.some((v) => v.toLowerCase() === raw.toLowerCase())) {
				variantsModern = [...variantsModern, raw];
			}
			variantDraftModern = '';
		} else {
			if (!variantsTraditional.some((v) => v.toLowerCase() === raw.toLowerCase())) {
				variantsTraditional = [...variantsTraditional, raw];
			}
			variantDraftTrad = '';
		}
	}

	function removeVariantChip(target: 'modern' | 'traditional', value: string) {
		if (target === 'modern') {
			variantsModern = variantsModern.filter((v) => v !== value);
		} else {
			variantsTraditional = variantsTraditional.filter((v) => v !== value);
		}
	}

	async function handleSubmit(e: SubmitEvent) {
		e.preventDefault();
		errorMsg = '';

		if (mode === 'entry') {
			// Flush any pending variant draft
			if (variantDraftModern.trim()) addVariantChip('modern');
			if (variantDraftTrad.trim()) addVariantChip('traditional');

			const de = newDe.trim();
			const mod = newModern.trim();
			const trad = newTraditional.trim();

			if (!de || (!mod && !trad)) {
				errorMsg = 'Bitte Hochdeutsch und mindestens eine Basler Form ausfüllen.';
				return;
			}
			if (!licenseAccepted) {
				errorMsg = 'Bitte kurz die CC BY-SA 4.0 Freigabe bestätigen.';
				return;
			}

			const pii = checkForSensitiveData(
				de,
				mod,
				trad,
				noteText,
				...variantsModern,
				...variantsTraditional
			);
			if (!pii.ok) {
				errorMsg = `Datenschutz: ${pii.reasons.join(' · ')}`;
				return;
			}

			submitting = true;
			try {
				const res = await fetch('/api/entries', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						entryType,
						de,
						bsModern: mod,
						bsTraditional: trad,
						variantsModern,
						variantsTraditional,
						grammarTags: context.fromAiCorrection ? ['ki-korrektur'] : [],
						notes: noteText.trim(),
						authorName: authorName.trim() || 'Community',
						licenseAccepted
					})
				});
				const payload = await res.json();
				if (!res.ok) {
					errorMsg = payload.error ?? 'Speichern fehlgeschlagen.';
					return;
				}
				try {
					localStorage.setItem(CONSENT_STORAGE_KEY, '1');
				} catch {
					// Ignore storage errors
				}
				onEntryCreated?.(payload.entry, Boolean(payload.pending));
				onSaved?.(
					context.fromAiCorrection
						? payload.pending
							? 'Merci! Korrektur als Wörterbuch-Eintrag gespeichert – nach Prüfung auch Teil der Testsatz-Sammlung.'
							: 'Merci! Korrektur ist jetzt im Wörterbuch.'
						: payload.pending
							? 'Merci! Gespeichert – erscheint nach kurzer Prüfung.'
							: 'Merci! Dein Eintrag ist jetzt im Wörterbuch.'
				);
				close();
			} catch {
				errorMsg = 'Keine Verbindung. Bitte später erneut versuchen.';
			} finally {
				submitting = false;
			}
			return;
		}

		// Correction or Variant suggestion
		const src = sourceText.trim();
		const prop = proposedText.trim();
		if (!src || !prop) {
			errorMsg = 'Bitte beide Felder ausfüllen.';
			return;
		}

		const pii = checkForSensitiveData(src, prop, noteText);
		if (!pii.ok) {
			errorMsg = `Datenschutz: ${pii.reasons.join(' · ')}`;
			return;
		}

		submitting = true;
		try {
			const res = await fetch('/api/suggestions', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					entryId: context.entry?.id ?? null,
					kind: mode === 'variant' ? 'variant' : 'correction',
					sourceText: src,
					direction,
					dialectStyle: style,
					proposedTranslation: prop,
					notes: noteText.trim(),
					authorName: authorName.trim() || 'Anonym'
				})
			});
			const payload = await res.json();
			if (!res.ok) {
				errorMsg = payload.error ?? 'Senden fehlgeschlagen.';
				return;
			}
			onSaved?.(
				mode === 'variant'
					? 'Merci! Deine Variante wurde eingereicht.'
					: 'Merci! Deine Korrektur wurde eingereicht.'
			);
			close();
		} catch {
			errorMsg = 'Keine Verbindung. Bitte später erneut versuchen.';
		} finally {
			submitting = false;
		}
	}
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open}
	<div
		class="fixed inset-0 z-50 flex items-end justify-end bg-basel-ink/35 backdrop-blur-[2px]"
		role="dialog"
		aria-modal="true"
		aria-labelledby="sheet-title"
	>
		<!-- Backdrop click target -->
		<button
			type="button"
			onclick={close}
			aria-label="Schliessen"
			class="absolute inset-0 h-full w-full cursor-default"
		></button>

		<!-- Sheet / Drawer Surface -->
		<div
			class="animate-sheet-mobile animate-sheet-desktop relative z-10 flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:h-full sm:max-h-none sm:max-w-md sm:rounded-none sm:rounded-l-2xl"
		>
			<!-- Mobile drag handle -->
			<div class="flex justify-center pt-2.5 pb-1 sm:hidden">
				<span class="h-1 w-10 rounded-full bg-stone-300"></span>
			</div>

			<!-- Header -->
			<div class="flex items-center justify-between gap-3 border-b border-hairline px-5 py-3.5">
				<div class="min-w-0">
					<h2 id="sheet-title" class="text-base font-bold tracking-tight text-basel-ink">
						{#if mode === 'variant'}
							Variante ergänzen
						{:else if mode === 'correction'}
							Korrektur vorschlagen
						{:else if context.fromAiCorrection}
							KI-Übersetzung korrigieren
						{:else}
							Neuer Eintrag
						{/if}
					</h2>
				</div>

				<button
					type="button"
					onclick={close}
					aria-label="Schliessen"
					class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-stone-500 transition hover:bg-surface-subtle hover:text-basel-ink cursor-pointer"
				>
					<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
						<path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
					</svg>
				</button>
			</div>

			<!-- Mode Switcher (between Correction & Variant when contextual) -->
			{#if mode !== 'entry'}
				<div class="border-b border-hairline/70 bg-paper/70 px-5 py-2.5">
					<div class="grid grid-cols-2 rounded-xl bg-surface-subtle p-1 text-xs font-semibold">
						<button
							type="button"
							onclick={() => {
								mode = 'variant';
								proposedText = '';
							}}
							class="min-h-9 rounded-lg transition cursor-pointer {mode === 'variant'
								? 'bg-white text-basel-ink shadow-2xs'
								: 'text-stone-500 hover:text-basel-ink'}"
						>
							+ Variante
						</button>
						<button
							type="button"
							onclick={() => {
								mode = 'correction';
								if (!proposedText && currentText) proposedText = currentText;
							}}
							class="min-h-9 rounded-lg transition cursor-pointer {mode === 'correction'
								? 'bg-white text-basel-ink shadow-2xs'
								: 'text-stone-500 hover:text-basel-ink'}"
						>
							Korrigieren
						</button>
					</div>
				</div>
			{/if}

			<!-- Body -->
			<form onsubmit={handleSubmit} class="flex flex-1 flex-col overflow-y-auto px-5 py-4">
				<div class="flex-1 space-y-4">
					{#if errorMsg}
						<div class="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
							{errorMsg}
						</div>
					{/if}

					{#if mode === 'variant' || mode === 'correction'}
						<!-- Dialect style pill when translating into Basel -->
						{#if direction === 'de-to-bs'}
							<div class="flex items-center justify-between gap-2">
								<span class="text-xs font-semibold text-stone-500">Stil</span>
								<div class="inline-flex rounded-xl bg-surface-subtle p-0.5 text-xs font-semibold">
									<button
										type="button"
										onclick={() => {
											style = 'modern';
											if (context.entry) {
												currentText = context.entry.bsModern;
												if (mode === 'correction') proposedText = currentText;
											}
										}}
										class="min-h-8 rounded-lg px-3 transition cursor-pointer {style === 'modern'
											? 'bg-basel-ink text-white'
											: 'text-stone-600 hover:text-basel-ink'}"
									>
										Modern
									</button>
									<button
										type="button"
										onclick={() => {
											style = 'traditional';
											if (context.entry) {
												currentText = context.entry.bsTraditional;
												if (mode === 'correction') proposedText = currentText;
											}
										}}
										class="min-h-8 rounded-lg px-3 transition cursor-pointer {style === 'traditional'
											? 'bg-basel-red text-white'
											: 'text-stone-600 hover:text-basel-ink'}"
									>
										Traditionell
									</button>
								</div>
							</div>
						{/if}

						<!-- Context preview card -->
						<div class="rounded-2xl border border-hairline bg-paper p-3.5 space-y-2">
							<div>
								<label for="sheet-src" class="block text-[11px] font-semibold uppercase tracking-wider text-stone-400">
									{direction === 'de-to-bs' ? 'Hochdeutsch' : 'Basler Mundart'}
								</label>
								<input
									id="sheet-src"
									type="text"
									required
									bind:value={sourceText}
									class="mt-1 w-full rounded-lg border border-transparent bg-transparent py-0.5 text-sm font-semibold text-basel-ink focus:border-hairline focus:bg-white focus:px-2 focus:outline-none"
								/>
							</div>

							{#if currentText}
								<div class="border-t border-hairline/70 pt-2">
									<span class="block text-[11px] font-semibold uppercase tracking-wider text-stone-400">
										Aktuell
									</span>
									<p class="mt-0.5 text-sm text-stone-600">{currentText}</p>
								</div>
							{/if}

							{#if mode === 'variant' && existingVariants.length > 0}
								<div class="border-t border-hairline/70 pt-2">
									<span class="block text-[11px] font-semibold uppercase tracking-wider text-stone-400 mb-1.5">
										Bekannte Varianten
									</span>
									<div class="flex flex-wrap gap-1.5">
										{#each existingVariants as v}
											<span class="rounded-full border border-hairline bg-white px-2.5 py-0.5 text-xs text-stone-700">
												{v}
											</span>
										{/each}
									</div>
								</div>
							{/if}
						</div>

						<!-- Main proposal input -->
						<div>
							<label for="sheet-proposal" class="mb-1.5 block text-xs font-semibold text-basel-ink">
								{mode === 'variant' ? 'Weitere Variante' : 'Deine Version'}
							</label>
							<input
								id="sheet-proposal"
								type="text"
								required
								bind:value={proposedText}
								placeholder={mode === 'variant'
									? style === 'traditional'
										? 'z. B. Barabli, Kääs…'
										: 'z. B. Chäs, Nastuech…'
									: 'Wie sagst du es auf Baseldütsch?'}
								class="w-full rounded-xl border border-hairline bg-white px-3.5 py-3 text-base font-medium text-basel-ink placeholder:text-stone-400 focus:border-basel-ink focus:outline-none"
							/>
						</div>
					{:else}
						<!-- NEW ENTRY MODE -->
						{#if context.fromAiCorrection}
							<div class="rounded-xl border border-amber-200/80 bg-amber-50/75 px-3.5 py-2.5 text-xs leading-relaxed text-amber-950">
								Legt direkt einen <strong>Wörterbuch-Eintrag</strong> an. Nach kurzer Prüfung wird er für zukünftige Übersetzungen und die Testsatz-Sammlung verwendet.
							</div>
						{/if}

						<div class="grid grid-cols-3 rounded-xl bg-surface-subtle p-1 text-xs font-semibold">
							{#each [
								{ id: 'word', label: 'Wort' },
								{ id: 'phrase', label: 'Satz' },
								{ id: 'idiom', label: 'Ausdruck' }
							] as tab}
								<button
									type="button"
									onclick={() => (entryType = tab.id as 'word' | 'phrase' | 'idiom')}
									class="min-h-9 rounded-lg transition cursor-pointer {entryType === tab.id
										? 'bg-white text-basel-ink shadow-2xs'
										: 'text-stone-500 hover:text-basel-ink'}"
								>
									{tab.label}
								</button>
							{/each}
						</div>

						<div>
							<label for="entry-de" class="mb-1 block text-xs font-semibold text-basel-ink">
								Hochdeutsch *
							</label>
							<input
								id="entry-de"
								type="text"
								required
								bind:value={newDe}
								placeholder={entryType === 'word' ? 'z. B. Regenschirm' : 'z. B. Ich gehe einkaufen.'}
								class="w-full rounded-xl border border-hairline bg-white px-3.5 py-2.5 text-sm text-basel-ink placeholder:text-stone-400 focus:border-basel-ink focus:outline-none"
							/>
						</div>

						<div class="grid gap-3">
							<div>
								<label for="entry-mod" class="mb-1 block text-xs font-semibold text-basel-ink">
									Modern <span class="font-normal text-stone-400">(Baseldütsch)</span>
								</label>
								<input
									id="entry-mod"
									type="text"
									bind:value={newModern}
									placeholder={entryType === 'word' ? 'z. B. Schirm' : 'z. B. Ich gang go poschte.'}
									class="w-full rounded-xl border border-hairline bg-white px-3.5 py-2.5 text-sm text-basel-ink placeholder:text-stone-400 focus:border-basel-ink focus:outline-none"
								/>
							</div>

							<div>
								<label for="entry-trad" class="mb-1 block text-xs font-semibold text-basel-red">
									Traditionell <span class="font-normal text-stone-400">(Baseldytsch, optional)</span>
								</label>
								<input
									id="entry-trad"
									type="text"
									bind:value={newTraditional}
									placeholder={entryType === 'word' ? 'z. B. Baaräbli' : 'z. B. Ych gang go poschte.'}
									class="w-full rounded-xl border border-hairline bg-white px-3.5 py-2.5 text-sm text-basel-ink placeholder:text-stone-400 focus:border-basel-red focus:outline-none"
								/>
							</div>
						</div>

						<!-- Interactive Variant Chip Builder -->
						<div class="rounded-2xl border border-hairline bg-paper p-3.5 space-y-2.5">
							<div class="text-xs font-semibold text-basel-ink">
								Wortvarianten <span class="font-normal text-stone-400">(optional)</span>
							</div>

							<div class="flex gap-1.5">
								<input
									type="text"
									bind:value={variantDraftModern}
									onkeydown={(e) => {
										if (e.key === 'Enter') {
											e.preventDefault();
											addVariantChip('modern');
										}
									}}
									placeholder="Moderne Variante + Enter"
									class="min-w-0 flex-1 rounded-lg border border-hairline bg-white px-3 py-2 text-xs text-basel-ink placeholder:text-stone-400 focus:border-basel-ink focus:outline-none"
								/>
								<button
									type="button"
									onclick={() => addVariantChip('modern')}
									class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-hairline bg-white text-sm font-bold text-basel-ink hover:bg-surface-subtle cursor-pointer"
									aria-label="Moderne Variante hinzufügen"
								>
									+
								</button>
							</div>

							{#if variantsModern.length > 0}
								<div class="flex flex-wrap gap-1.5">
									{#each variantsModern as v}
										<span class="inline-flex items-center gap-1 rounded-full bg-white border border-hairline px-2.5 py-1 text-xs font-medium text-basel-ink">
											{v}
											<button
												type="button"
												onclick={() => removeVariantChip('modern', v)}
												aria-label="Entfernen"
												class="text-stone-400 hover:text-basel-red cursor-pointer"
											>
												×
											</button>
										</span>
									{/each}
								</div>
							{/if}

							<div class="flex gap-1.5">
								<input
									type="text"
									bind:value={variantDraftTrad}
									onkeydown={(e) => {
										if (e.key === 'Enter') {
											e.preventDefault();
											addVariantChip('traditional');
										}
									}}
									placeholder="Traditionelle Variante + Enter"
									class="min-w-0 flex-1 rounded-lg border border-hairline bg-white px-3 py-2 text-xs text-basel-ink placeholder:text-stone-400 focus:border-basel-red focus:outline-none"
								/>
								<button
									type="button"
									onclick={() => addVariantChip('traditional')}
									class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-hairline bg-white text-sm font-bold text-basel-red hover:bg-basel-red-soft cursor-pointer"
									aria-label="Traditionelle Variante hinzufügen"
								>
									+
								</button>
							</div>

							{#if variantsTraditional.length > 0}
								<div class="flex flex-wrap gap-1.5">
									{#each variantsTraditional as v}
										<span class="inline-flex items-center gap-1 rounded-full bg-basel-red-soft border border-rose-200 px-2.5 py-1 text-xs font-medium text-basel-red">
											{v}
											<button
												type="button"
												onclick={() => removeVariantChip('traditional', v)}
												aria-label="Entfernen"
												class="text-rose-400 hover:text-basel-red cursor-pointer"
											>
												×
											</button>
										</span>
									{/each}
								</div>
							{/if}
						</div>

						<!-- Compact License Checkbox -->
						<label class="flex items-start gap-2.5 rounded-xl bg-paper px-3 py-2.5 text-xs text-stone-600 cursor-pointer">
							<input
								type="checkbox"
								bind:checked={licenseAccepted}
								class="mt-0.5 h-4 w-4 rounded border-stone-300 accent-basel-ink"
							/>
							<span>Selbst verfasst · Freigabe unter <strong>CC BY-SA 4.0</strong></span>
						</label>
					{/if}

					<!-- Progressive Disclosure: Optional Details -->
					<div>
						<button
							type="button"
							onclick={() => (showOptional = !showOptional)}
							class="inline-flex items-center gap-1.5 py-1 text-xs font-medium text-stone-500 hover:text-basel-ink cursor-pointer"
						>
							<span>{showOptional ? '−' : '+'}</span>
							<span>Hinweis oder Name (optional)</span>
						</button>

						{#if showOptional}
							<div class="mt-2 grid gap-2.5">
								<input
									type="text"
									bind:value={noteText}
									placeholder="Kurzer Hinweis (z. B. Aussprache, Kontext)"
									class="w-full rounded-xl border border-hairline bg-white px-3.5 py-2.5 text-xs text-basel-ink placeholder:text-stone-400 focus:border-basel-ink focus:outline-none"
								/>
								<input
									type="text"
									bind:value={authorName}
									placeholder="Dein Name / Kürzel"
									class="w-full rounded-xl border border-hairline bg-white px-3.5 py-2.5 text-xs text-basel-ink placeholder:text-stone-400 focus:border-basel-ink focus:outline-none"
								/>
							</div>
						{/if}
					</div>
				</div>

				<!-- Footer Submit -->
				<div class="mt-5 flex items-center justify-between gap-3 border-t border-hairline pt-4 pb-safe">
					<span class="text-[11px] text-stone-400">Ohne persönliche Daten</span>
					<button
						type="submit"
						disabled={submitting}
						class="inline-flex min-h-11 items-center justify-center rounded-xl bg-basel-ink px-5 text-sm font-semibold text-white transition hover:bg-stone-800 disabled:opacity-40 cursor-pointer"
					>
						{#if submitting}
							Sende…
						{:else if mode === 'variant'}
							Variante senden
						{:else if mode === 'correction'}
							Korrektur senden
						{:else}
							Eintrag senden
						{/if}
					</button>
				</div>
			</form>
		</div>
	</div>
{/if}
