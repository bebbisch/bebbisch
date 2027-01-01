<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import { hasSuspiciousFormArtifacts } from '$lib/shared/lexicon';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	type EntryItem = PageData['pendingEntries'][number];

	function pickVariant(event: MouseEvent, fieldName: 'bsModern' | 'bsTraditional', value: string) {
		const formEl = (event.currentTarget as HTMLElement).closest('form');
		const input = formEl?.elements.namedItem(fieldName) as HTMLInputElement | null;
		if (input) {
			input.value = value;
			input.focus();
		}
	}

	const readinessBadge: Record<string, string> = {
		collecting: 'bg-stone-100 text-stone-700 border border-stone-200',
		approaching: 'bg-amber-50 text-amber-900 border border-amber-200',
		recommended: 'bg-emerald-50 text-emerald-800 border border-emerald-200',
		overdue: 'bg-rose-50 text-rose-800 border border-rose-200'
	};

	const readinessBar: Record<string, string> = {
		collecting: 'bg-stone-700',
		approaching: 'bg-amber-500',
		recommended: 'bg-emerald-600',
		overdue: 'bg-basel-red'
	};
</script>

<svelte:head>
	<title>Moderation – Bebbisch.ch</title>
</svelte:head>

{#snippet entryEditorCard(entry: EntryItem, isDirectEdit: boolean)}
	{@const suspicious = hasSuspiciousFormArtifacts(entry)}
	<div
		id="entry-{entry.id}"
		class="rounded-2xl border bg-white p-4 shadow-2xs sm:p-5 {data.editId === entry.id
			? 'border-basel-red ring-2 ring-basel-red/15'
			: suspicious
				? 'border-amber-300'
				: 'border-stone-200'}"
	>
		<div class="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-stone-600">
			<span class="flex flex-wrap items-center gap-1.5">
				<span class="font-mono text-stone-400">#{entry.id}</span>
				<span>Von <strong>{entry.authorName}</strong></span>
				{#if entry.status === 'verified'}
					<span class="rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-800">
						Verifiziert ✓
					</span>
				{:else if entry.status === 'community'}
					<span class="rounded-full bg-sky-50 px-2 py-0.5 font-semibold text-sky-900">
						Community
					</span>
				{:else}
					<span class="rounded-full bg-stone-100 px-2 py-0.5 font-medium text-stone-700">
						Wartet auf Freigabe
					</span>
				{/if}
				{#if suspicious}
					<span class="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-950">
						Form-Artefakt prüfen
					</span>
				{/if}
				{#if entry.grammarTags.includes('ki-korrektur')}
					<span class="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">
						KI-Korrektur
					</span>
				{/if}
				{#if entry.grammarTags.includes('trainieren')}
					<span class="rounded-full bg-sky-100 px-2 py-0.5 font-semibold text-sky-900">
						Aus Training
					</span>
				{/if}
				{#if entry.grammarTags.includes('modern-native')}
					<span class="rounded-full bg-stone-100 px-2 py-0.5 font-medium text-stone-600">
						Modern eingereicht
					</span>
				{:else if entry.grammarTags.includes('trad-native')}
					<span class="rounded-full bg-rose-50 px-2 py-0.5 font-medium text-rose-700">
						Traditionell eingereicht
					</span>
				{/if}
			</span>
			{#if entry.flags > 0}
				<span class="rounded-full bg-rose-100 px-2.5 py-0.5 font-semibold text-rose-800">
					⚑ {entry.flags}× gemeldet
				</span>
			{:else}
				<span class="text-stone-400">{entry.slug}</span>
			{/if}
		</div>

		<form method="POST" action="?/moderateEntry" class="space-y-3">
			<input type="hidden" name="id" value={entry.id} />
			<input type="hidden" name="_styleControls" value="1" />
			<input type="hidden" name="_variantControls" value="1" />

			<div class="grid gap-3 md:grid-cols-3">
				<div>
					<label class="mb-1 block text-xs font-semibold text-stone-800" for="ent-de-{entry.id}">
						Hochdeutsch
					</label>
					<input
						id="ent-de-{entry.id}"
						name="de"
						type="text"
						required
						maxlength="240"
						value={entry.de}
						class="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
					/>
				</div>

				<div>
					<label class="mb-1 block text-xs font-semibold text-stone-800" for="ent-mod-{entry.id}">
						Modernes Baseldütsch
						<span class="font-normal text-stone-500">(optional)</span>
					</label>
					<input
						id="ent-mod-{entry.id}"
						name="bsModern"
						type="text"
						maxlength="240"
						value={entry.bsModern}
						placeholder="Leer lassen, falls unklar"
						class="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
					/>
					{#if entry.variantsModern.length > 0}
						<div class="mt-1.5 flex flex-wrap items-center gap-1 text-xs">
							<span class="text-stone-500">Varianten:</span>
							{#each entry.variantsModern as v}
								<button
									type="button"
									onclick={(e) => pickVariant(e, 'bsModern', v)}
									title="Antippen, um «{v}» als Hauptform einzusetzen"
									class="rounded-full border border-stone-200 bg-stone-100 px-2.5 py-0.5 text-stone-700 hover:bg-stone-200 cursor-pointer"
								>
									{v}
								</button>
							{/each}
						</div>
					{/if}
				</div>

				<div>
					<label class="mb-1 block text-xs font-semibold text-stone-800" for="ent-trad-{entry.id}">
						Traditionelles Baseldytsch
						<span class="font-normal text-stone-500">(optional)</span>
					</label>
					<input
						id="ent-trad-{entry.id}"
						name="bsTraditional"
						type="text"
						maxlength="240"
						value={entry.bsTraditional}
						placeholder="Leer lassen, falls unklar"
						class="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
					/>
					{#if entry.variantsTraditional.length > 0}
						<div class="mt-1.5 flex flex-wrap items-center gap-1 text-xs">
							<span class="text-stone-500">Varianten:</span>
							{#each entry.variantsTraditional as v}
								<button
									type="button"
									onclick={(e) => pickVariant(e, 'bsTraditional', v)}
									title="Antippen, um «{v}» als Hauptform einzusetzen"
									class="rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-rose-800 hover:bg-rose-100 cursor-pointer"
								>
									{v}
								</button>
							{/each}
						</div>
					{/if}
				</div>
			</div>

			<div>
				<label class="mb-1 block text-xs font-semibold text-stone-700" for="ent-notes-{entry.id}">
					Hinweis / Quelle <span class="font-normal text-stone-500">(optional)</span>
				</label>
				<input
					id="ent-notes-{entry.id}"
					name="notes"
					type="text"
					maxlength="240"
					value={entry.notes}
					placeholder="Optionaler Hinweis zur Verwendung oder Herkunft"
					class="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm"
				/>
			</div>

			<div class="flex flex-wrap items-center justify-between gap-2 pt-1">
				<div class="flex flex-wrap gap-2">
					<button
						type="submit"
						name="status"
						value="verified"
						class="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
					>
						{isDirectEdit ? 'Speichern & Verifizieren ✓' : 'Verifizieren ✓'}
					</button>
					<button
						type="submit"
						name="status"
						value="community"
						class="rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-xs font-semibold text-stone-800 hover:bg-stone-50 cursor-pointer"
					>
						{isDirectEdit ? 'Als Community speichern' : 'In Community-Abstimmung'}
					</button>
				</div>

				<button
					type="submit"
					formaction="?/deleteEntry"
					formnovalidate
					class="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
				>
					Löschen
				</button>
			</div>

			<details
				open={isDirectEdit || suspicious || entry.variantsModern.length > 0 || entry.variantsTraditional.length > 0}
				class="rounded-xl bg-stone-50 px-3 py-2 text-xs text-stone-600"
			>
				<summary class="cursor-pointer font-medium text-stone-700 select-none">
					Erweiterte Optionen (Varianten bereinigen, Eintragsart, Trainingsfreigabe)
				</summary>
				<div class="mt-2.5 space-y-2.5 border-t border-stone-200 pt-2.5">
					<div class="grid gap-2.5 sm:grid-cols-2">
						<div>
							<label class="mb-1 block font-medium text-stone-700" for="ent-vmod-{entry.id}">
								Moderne Varianten (mit Komma trennen)
							</label>
							<input
								id="ent-vmod-{entry.id}"
								name="variantsModern"
								type="text"
								maxlength="240"
								value={entry.variantsModern.join(', ')}
								placeholder="Leer lassen, um Varianten zu entfernen"
								class="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
							/>
						</div>
						<div>
							<label class="mb-1 block font-medium text-stone-700" for="ent-vtrad-{entry.id}">
								Traditionelle Varianten (mit Komma trennen)
							</label>
							<input
								id="ent-vtrad-{entry.id}"
								name="variantsTraditional"
								type="text"
								maxlength="240"
								value={entry.variantsTraditional.join(', ')}
								placeholder="Leer lassen, um Varianten zu entfernen"
								class="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
							/>
						</div>
					</div>

					<div class="grid gap-2.5 sm:grid-cols-2">
						<div>
							<label class="mb-1 block font-medium text-stone-700" for="ent-type-{entry.id}">
								Eintragsart
							</label>
							<select
								id="ent-type-{entry.id}"
								name="entryType"
								class="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
							>
								<option value="word" selected={entry.entryType === 'word'}>Wort / Begriff</option>
								<option value="phrase" selected={entry.entryType === 'phrase'}>Satz</option>
								<option value="idiom" selected={entry.entryType === 'idiom'}>Redewendung / Ausdruck</option>
							</select>
						</div>
						<div>
							<label class="mb-1 block font-medium text-stone-700" for="ent-sense-{entry.id}">
								Lesart / Wortart (optional)
							</label>
							<input
								id="ent-sense-{entry.id}"
								name="sense"
								type="text"
								maxlength="240"
								value={entry.sense}
								placeholder="z. B. Substantiv, Verb, Fasnacht"
								class="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
							/>
						</div>
					</div>

					<div class="flex flex-wrap items-center gap-3">
						<span class="font-medium text-stone-700">Geprüfte Formen:</span>
						<label class="flex items-center gap-1.5">
							<input type="checkbox" name="reviewedStyle" value="modern" checked />
							Modern
						</label>
						<label class="flex items-center gap-1.5">
							<input type="checkbox" name="reviewedStyle" value="traditional" checked />
							Traditionell
						</label>
					</div>
					<label class="flex items-center gap-2">
						<input
							type="checkbox"
							name="trainingApproved"
							checked={isDirectEdit ? entry.trainingApproved : true}
						/>
						Bei Verifizierung für KI-Training freigeben
					</label>
					<label class="flex items-center gap-2">
						<input type="checkbox" name="includeInEval" />
						Stattdessen als reinen Testsatz speichern (kein KI-Training)
					</label>
				</div>
			</details>
		</form>
	</div>
{/snippet}

<section class="mx-auto max-w-4xl px-4 pt-6 pb-20 sm:px-6 sm:py-10">
	<div class="mb-6 flex flex-wrap items-start justify-between gap-3">
		<div>
			<h1 class="text-2xl font-extrabold tracking-tight text-stone-900">Moderation</h1>
			<p class="mt-1 text-sm text-stone-600">
				Vorschläge prüfen, beliebige Wörterbucheinträge direkt korrigieren und den Stand fürs nächste KI-Training im
				Blick behalten.
			</p>
		</div>

		{#if data.user}
			<div class="flex flex-wrap items-center gap-2">
				{#if data.user.isModerator}
					<a
						href="/admin/saetze"
						class="rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-800 hover:bg-stone-50 transition"
					>
						Satzwerkstatt →
					</a>
				{/if}
				<span class="rounded-full bg-stone-100 px-3 py-1.5 text-xs font-medium text-stone-700">
					{data.user.name}
				</span>
				<form method="POST" action="/auth/logout">
					<button
						type="submit"
						class="rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50 transition cursor-pointer"
					>
						Abmelden
					</button>
				</form>
			</div>
		{/if}
	</div>

	{#if !data.user}
		<div class="rounded-2xl border border-stone-200 bg-white p-8 text-center shadow-xs">
			<h2 class="text-lg font-bold text-stone-900">Anmeldung für Moderatoren</h2>
			<p class="mx-auto mt-2 max-w-md text-sm text-stone-600">
				Melde dich mit deinem <strong>{data.providerName}</strong>-Konto an, um neue Vorschläge zu prüfen und
				bestehende Einträge zu korrigieren.
			</p>

			{#if data.authError}
				<div
					class="mx-auto mt-4 max-w-md rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800"
				>
					Anmeldung fehlgeschlagen: <code>{data.authError}</code>
				</div>
			{/if}

			{#if data.oidcConfigured}
				<a
					href="/auth/login"
					data-sveltekit-reload
					data-sveltekit-preload-data="off"
					class="mt-6 inline-flex items-center gap-2 rounded-xl bg-stone-900 px-5 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-stone-800 transition"
				>
					Mit {data.providerName} anmelden
				</a>
			{:else}
				<div
					class="mx-auto mt-5 max-w-md rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
				>
					Cloudron OIDC ist in dieser Umgebung noch nicht aktiv.
				</div>
			{/if}
		</div>
	{:else if !data.user.isModerator}
		<div class="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-900">
			Dein Konto (<strong>{data.user.email}</strong>) hat aktuell keine Moderationsrechte (<code>
				ADMIN_EMAILS
			</code>
			in <code>/app/data/env</code> prüfen).
		</div>
	{:else}
		{#if form?.message}
			<div class="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
				{form.message}
			</div>
		{/if}
		{#if form?.error}
			<div class="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
				{form.error}
			</div>
		{/if}

		<!-- Compact stats bar -->
		<div class="mb-5 grid grid-cols-3 gap-2.5 sm:gap-4">
			<div class="rounded-2xl border border-stone-200 bg-white px-3 py-3 sm:p-4">
				<div class="text-[11px] font-medium text-stone-600 sm:text-xs">Vorschläge</div>
				<div class="mt-0.5 text-xl font-extrabold text-stone-900 tabular-nums sm:text-2xl">
					{data.pendingSuggestions.length}
				</div>
			</div>
			<div class="rounded-2xl border border-stone-200 bg-white px-3 py-3 sm:p-4">
				<div class="text-[11px] font-medium text-stone-600 sm:text-xs">Offene &amp; gemeldete</div>
				<div class="mt-0.5 text-xl font-extrabold text-stone-900 tabular-nums sm:text-2xl">
					{data.pendingEntries.length}
				</div>
			</div>
			<div class="rounded-2xl border border-stone-200 bg-white px-3 py-3 sm:p-4">
				<div class="text-[11px] font-medium text-stone-600 sm:text-xs">Im Wörterbuch</div>
				<div class="mt-0.5 text-xl font-extrabold text-stone-900 tabular-nums sm:text-2xl">{data.publicCount}</div>
			</div>
		</div>

		<!-- Model Training Readiness Indicator -->
		{#if data.trainingReadiness}
			{@const tr = data.trainingReadiness}
			<div class="mb-6 rounded-2xl border border-stone-200 bg-white p-4 shadow-2xs sm:p-5">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<div class="flex flex-wrap items-center gap-2">
						<h2 class="text-sm font-bold text-stone-900 sm:text-base">Nächstes KI-Modell-Training</h2>
						<span class="rounded-full px-2.5 py-0.5 text-xs font-semibold {readinessBadge[tr.status]}">
							{tr.statusLabel}
						</span>
					</div>
					<span class="text-xs font-semibold text-stone-700 tabular-nums">
						{tr.newPointsSinceBaseline} / {tr.targetPoints} Punkte ({tr.rawPercent} %)
					</span>
				</div>

				<div class="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-stone-100">
					<div
						class="h-full rounded-full transition-all duration-300 {readinessBar[tr.status]}"
						style="width: {tr.progressPercent}%"
					></div>
				</div>

				<p class="mt-2.5 text-xs leading-relaxed text-stone-700 sm:text-sm">
					{tr.summary}
				</p>

				{#if tr.moderationHint}
					<p class="mt-1.5 text-xs font-medium text-amber-900">
						{tr.moderationHint}
					</p>
				{/if}

				<div class="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
					<div class="rounded-xl bg-stone-50 px-3 py-2">
						<span class="block text-[11px] text-stone-500">KI-Korrekturen (×3)</span>
						<strong class="text-sm font-bold text-stone-900 tabular-nums">{tr.approvedAiCorrections}</strong>
					</div>
					<div class="rounded-xl bg-stone-50 px-3 py-2">
						<span class="block text-[11px] text-stone-500">Satzwerkstatt (×2.5)</span>
						<strong class="text-sm font-bold text-stone-900 tabular-nums">{tr.releasedSentences}</strong>
					</div>
					<div class="rounded-xl bg-stone-50 px-3 py-2">
						<span class="block text-[11px] text-stone-500">Geprüfte Sätze (×2)</span>
						<strong class="text-sm font-bold text-stone-900 tabular-nums">{tr.approvedPhrases}</strong>
					</div>
					<div class="rounded-xl bg-stone-50 px-3 py-2">
						<span class="block text-[11px] text-stone-500">Geprüfte Wörter (×1)</span>
						<strong class="text-sm font-bold text-stone-900 tabular-nums">{tr.approvedWords}</strong>
					</div>
				</div>

				<details class="mt-3 rounded-xl border border-stone-200/80 bg-stone-50/70 px-3.5 py-2.5 text-xs text-stone-600">
					<summary class="cursor-pointer font-semibold text-stone-700 select-none">
						Trainings-Export &amp; Modell-Zyklus verwalten
						{#if tr.lastTrainedAt}
							<span class="ml-1 font-normal text-stone-500">
								· Zuletzt trainiert: {new Date(tr.lastTrainedAt).toLocaleDateString('de-CH')}{tr.lastTrainedLabel
									? ` (${tr.lastTrainedLabel})`
									: ''}
							</span>
						{:else if tr.activeModelId}
							<span class="ml-1 font-normal text-stone-500">· Aktiv: {tr.activeModelId}</span>
						{/if}
					</summary>
					<div class="mt-3 space-y-3 border-t border-stone-200 pt-3">
						<div class="flex flex-wrap gap-2">
							<a
								data-sveltekit-reload
								href="/api/export?format=json&status=verified"
								class="rounded-lg border border-stone-300 bg-white px-3 py-1.5 font-semibold text-stone-800 hover:bg-stone-50"
							>
								Wörterbuch-Export (Schema v2) ↓
							</a>
							<a
								data-sveltekit-reload
								href="/api/corpus"
								class="rounded-lg border border-stone-300 bg-white px-3 py-1.5 font-semibold text-stone-800 hover:bg-stone-50"
							>
								Satzwerkstatt-Sätze ↓
							</a>
							<a
								data-sveltekit-reload
								href="/api/export?format=eval-jsonl&status=verified"
								class="rounded-lg border border-stone-300 bg-white px-3 py-1.5 font-semibold text-stone-800 hover:bg-stone-50"
							>
								Eval-Testsätze (JSONL) ↓
							</a>
						</div>
						<form method="POST" action="?/markModelTrained" class="flex flex-wrap items-center gap-2">
							<input
								type="text"
								name="modelLabel"
								maxlength="80"
								placeholder="z. B. bebbisch-mt-v4"
								class="min-w-44 flex-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-900"
							/>
							<button
								type="submit"
								class="rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-stone-800 cursor-pointer"
							>
								Neues Modell trainiert (Zähler ab jetzt)
							</button>
						</form>
					</div>
				</details>
			</div>
		{/if}

		<!-- Direct Dictionary Search & Edit for ANY Entry -->
		<div id="suche" class="mb-8 rounded-2xl border border-stone-200 bg-white p-4 shadow-2xs sm:p-5">
			<div class="flex flex-wrap items-center justify-between gap-2">
				<div>
					<h2 class="text-sm font-bold text-stone-900 sm:text-base">
						Wörterbuch durchsuchen &amp; Einträge direkt korrigieren
					</h2>
					<p class="mt-0.5 text-xs text-stone-600">
						Bestehende Wörter, Sätze, Varianten oder fehlerhafte Importe (z. B. mit «a) …» oder `#ID`) suchen und
						sofort bearbeiten.
					</p>
				</div>
				{#if data.suspiciousCount > 0}
					<a
						href="/admin?artifacts=1#suche"
						class="rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-950 hover:bg-amber-100 transition"
					>
						Form-Artefakte prüfen ({data.suspiciousCount})
					</a>
				{/if}
			</div>

			<form method="GET" action="/admin#suche" class="mt-3 flex flex-wrap items-center gap-2">
				<input
					type="search"
					name="q"
					value={data.searchQuery}
					placeholder="Wort, Satz, Variante, #ID oder z. B. «a)» eingeben …"
					aria-label="Wörterbucheintrag zur Korrektur suchen"
					class="min-h-10 min-w-52 flex-1 rounded-xl border border-stone-300 px-3.5 py-2 text-sm text-stone-900 focus:border-stone-900 focus:outline-none"
				/>
				<button
					type="submit"
					class="min-h-10 rounded-xl bg-stone-900 px-4 text-xs font-semibold text-white hover:bg-stone-800 transition cursor-pointer sm:text-sm"
				>
					Suchen
				</button>
				{#if data.searchQuery || data.onlySuspicious || data.editId}
					<a
						href="/admin"
						class="inline-flex min-h-10 items-center rounded-xl border border-stone-300 bg-white px-3 text-xs font-semibold text-stone-700 hover:bg-stone-50"
					>
						Zurücksetzen
					</a>
				{/if}
			</form>

			{#if data.searchedEntries.length > 0}
				<div class="mt-4 space-y-4 border-t border-stone-200 pt-4">
					<p class="text-xs font-semibold text-stone-600">
						{data.onlySuspicious
							? `Auffällige Einträge mit möglichen Format-Artefakten (${data.searchedEntries.length}):`
							: `Gefundene Einträge zum direkten Bearbeiten (${data.searchedEntries.length}):`}
					</p>
					{#each data.searchedEntries as entry (entry.id)}
						{@render entryEditorCard(entry, true)}
					{/each}
				</div>
			{:else if data.searchQuery || data.onlySuspicious || data.editId}
				<p class="mt-4 rounded-xl bg-stone-50 px-3.5 py-3 text-xs text-stone-600">
					Keine passenden Einträge gefunden.
				</p>
			{/if}
		</div>

		{#if data.pendingSuggestions.length === 0 && data.pendingEntries.length === 0}
			<div
				class="rounded-2xl border border-dashed border-stone-300 bg-white p-8 text-center text-sm text-stone-600"
			>
				Alles erledigt! Aktuell warten keine neuen Vorschläge oder gemeldeten Einträge auf Prüfung.
			</div>
		{/if}

		<!-- Pending Suggestions -->
		{#if data.pendingSuggestions.length > 0}
			<div class="mb-10">
				<h2 class="mb-3 text-base font-bold text-stone-900 sm:text-lg">
					Verbesserungsvorschläge ({data.pendingSuggestions.length})
				</h2>

				<div class="space-y-4">
					{#each data.pendingSuggestions as s (s.id)}
						{@const linked = s.entryId ? data.linkedEntries[s.entryId] : undefined}
						<div class="rounded-2xl border border-stone-200 bg-white p-4 shadow-2xs sm:p-5">
							<div class="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-stone-600">
								<span class="flex flex-wrap items-center gap-1.5">
									<span>Von <strong>{s.authorName}</strong></span>
									<span class="rounded-full bg-stone-100 px-2 py-0.5 font-medium text-stone-700">
										{s.direction === 'de-to-bs' ? 'Deutsch → Baseldütsch' : 'Baseldütsch → Deutsch'} ·
										{s.dialectStyle === 'traditional' ? 'Traditionell' : 'Modern'}
									</span>
									{#if s.entryId}
										<a
											href="/admin?edit={s.entryId}#suche"
											class="rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-900 underline decoration-amber-300 hover:bg-amber-100"
										>
											{s.notes.startsWith('[Variante]') ? 'Neue Variante' : 'Korrektur'} zu #{s.entryId}
										</a>
									{/if}
								</span>
								<span class="text-stone-400">#{s.id}</span>
							</div>

							{#if linked}
								<div class="mb-3 rounded-xl border border-stone-200/80 bg-stone-50 px-3.5 py-2.5 text-xs text-stone-700">
									<span class="font-semibold text-stone-900">Aktuell im Wörterbuch (#{linked.id}):</span>
									<span class="ml-1">DE: «{linked.de}»</span>
									<span class="mx-1 text-stone-400">·</span>
									<span>Modern: «{linked.bsModern || '—'}»</span>
									<span class="mx-1 text-stone-400">·</span>
									<span>Traditionell: «{linked.bsTraditional || '—'}»</span>
								</div>
							{/if}

							<form method="POST" action="?/approveSuggestion" class="space-y-3">
								<input type="hidden" name="id" value={s.id} />

								<div class="grid gap-3 md:grid-cols-3">
									<div>
										<label class="mb-1 block text-xs font-semibold text-stone-800" for="sug-de-{s.id}">
											Hochdeutsch
										</label>
										<input
											id="sug-de-{s.id}"
											name="de"
											type="text"
											required
											maxlength="240"
											value={s.direction === 'de-to-bs' ? s.sourceText : s.proposedTranslation}
											class="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
										/>
									</div>
									<div>
										<label class="mb-1 block text-xs font-semibold text-stone-800" for="sug-mod-{s.id}">
											Modernes Baseldütsch
											<span class="font-normal text-stone-500">(optional)</span>
										</label>
										<input
											id="sug-mod-{s.id}"
											name="bsModern"
											type="text"
											maxlength="240"
											value={s.dialectStyle === 'modern'
												? s.direction === 'de-to-bs'
													? s.proposedTranslation
													: s.sourceText
												: ''}
											placeholder={linked?.bsModern ? `Bleibt «${linked.bsModern}» wenn leer` : 'z. B. moderne Schreibweise'}
											class="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
										/>
									</div>
									<div>
										<label class="mb-1 block text-xs font-semibold text-stone-800" for="sug-trad-{s.id}">
											Traditionelles Baseldytsch
											<span class="font-normal text-stone-500">(optional)</span>
										</label>
										<input
											id="sug-trad-{s.id}"
											name="bsTraditional"
											type="text"
											maxlength="240"
											value={s.dialectStyle === 'traditional'
												? s.direction === 'de-to-bs'
													? s.proposedTranslation
													: s.sourceText
												: ''}
											placeholder={linked?.bsTraditional
												? `Bleibt «${linked.bsTraditional}» wenn leer`
												: 'z. B. klassisches Baseldytsch'}
											class="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
										/>
									</div>
								</div>

								<div>
									<label class="mb-1 block text-xs font-semibold text-stone-700" for="sug-notes-{s.id}">
										Hinweis / Quelle <span class="font-normal text-stone-500">(optional)</span>
									</label>
									<input
										id="sug-notes-{s.id}"
										name="notes"
										type="text"
										maxlength="240"
										value={s.notes}
										placeholder="Optionaler Hinweis zur Verwendung oder Herkunft"
										class="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm"
									/>
								</div>

								<div class="flex flex-wrap items-center justify-between gap-2 pt-1">
									<div class="flex flex-wrap gap-2">
										<button
											type="submit"
											name="targetStatus"
											value="verified"
											class="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
										>
											Verifizieren ✓
										</button>
										<button
											type="submit"
											name="targetStatus"
											value="community"
											class="rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-xs font-semibold text-stone-800 hover:bg-stone-50 cursor-pointer"
										>
											In Community-Abstimmung
										</button>
									</div>

									<button
										type="submit"
										formaction="?/deleteSuggestion"
										formnovalidate
										class="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
									>
										Löschen
									</button>
								</div>

								<details class="rounded-xl bg-stone-50 px-3 py-2 text-xs text-stone-600">
									<summary class="cursor-pointer font-medium text-stone-700 select-none">
										Erweiterte Optionen
									</summary>
									<div class="mt-2.5 space-y-2 border-t border-stone-200 pt-2.5">
										<label class="flex items-center gap-2">
											<input type="checkbox" name="trainingApproved" checked />
											Bei Verifizierung für KI-Training freigeben
										</label>
										<label class="flex items-center gap-2">
											<input type="checkbox" name="includeInEval" />
											Stattdessen als reinen Testsatz speichern (kein KI-Training)
										</label>
										<div>
											<label class="mb-1 block font-medium text-stone-700" for="sug-sense-{s.id}">
												Lesart / Wortart (optional)
											</label>
											<input
												id="sug-sense-{s.id}"
												name="sense"
												type="text"
												maxlength="240"
												placeholder="z. B. Substantiv, Verb, Fasnacht"
												class="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
											/>
										</div>
									</div>
								</details>
							</form>
						</div>
					{/each}
				</div>
			</div>
		{/if}

		<!-- Pending / Flagged Entries -->
		{#if data.pendingEntries.length > 0}
			<div>
				<h2 class="mb-3 text-base font-bold text-stone-900 sm:text-lg">
					Offene &amp; gemeldete Einträge ({data.pendingEntries.length})
				</h2>

				<div class="space-y-4">
					{#each data.pendingEntries as entry (entry.id)}
						{@render entryEditorCard(entry, false)}
					{/each}
				</div>
			</div>
		{/if}

		<div class="mt-10 border-t border-stone-200 pt-4 text-right">
			<a
				data-sveltekit-reload
				href="/api/export?format=eval-jsonl&status=verified"
				class="text-xs font-medium text-stone-500 underline hover:text-stone-800"
			>
				Testsatz-Sammlung (JSONL) herunterladen ↓
			</a>
		</div>
	{/if}
</section>
