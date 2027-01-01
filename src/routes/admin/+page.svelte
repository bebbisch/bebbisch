<script lang="ts">
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	function pickVariant(event: MouseEvent, fieldName: 'bsModern' | 'bsTraditional', value: string) {
		const formEl = (event.currentTarget as HTMLElement).closest('form');
		const input = formEl?.elements.namedItem(fieldName) as HTMLInputElement | null;
		if (input) {
			input.value = value;
			input.focus();
		}
	}
</script>

<svelte:head>
	<title>Moderation – Bebbisch.ch</title>
</svelte:head>

<section class="mx-auto max-w-4xl px-4 pt-6 pb-20 sm:px-6 sm:py-10">
	<div class="mb-6 flex flex-wrap items-start justify-between gap-3">
		<div>
			<h1 class="text-2xl font-extrabold tracking-tight text-stone-900">Moderation</h1>
			<p class="mt-1 text-sm text-stone-600">
				Einträge kurz prüfen, bei Bedarf anpassen und mit einem Tipp freigeben.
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
				freizugeben.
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

		<!-- Compact stats bar (single row even on mobile) -->
		<div class="mb-6 grid grid-cols-3 gap-2.5 sm:gap-4">
			<div class="rounded-2xl border border-stone-200 bg-white px-3 py-3 sm:p-4">
				<div class="text-[11px] font-medium text-stone-600 sm:text-xs">Vorschläge</div>
				<div class="mt-0.5 text-xl font-extrabold text-stone-900 sm:text-2xl">
					{data.pendingSuggestions.length}
				</div>
			</div>
			<div class="rounded-2xl border border-stone-200 bg-white px-3 py-3 sm:p-4">
				<div class="text-[11px] font-medium text-stone-600 sm:text-xs">Offene Einträge</div>
				<div class="mt-0.5 text-xl font-extrabold text-stone-900 sm:text-2xl">
					{data.pendingEntries.length}
				</div>
			</div>
			<div class="rounded-2xl border border-stone-200 bg-white px-3 py-3 sm:p-4">
				<div class="text-[11px] font-medium text-stone-600 sm:text-xs">Im Wörterbuch</div>
				<div class="mt-0.5 text-xl font-extrabold text-stone-900 sm:text-2xl">{data.publicCount}</div>
			</div>
		</div>

		{#if data.pendingSuggestions.length === 0 && data.pendingEntries.length === 0}
			<div
				class="rounded-2xl border border-dashed border-stone-300 bg-white p-8 text-center text-sm text-stone-600"
			>
				Alles erledigt! Aktuell warten keine Vorschläge oder Einträge auf Prüfung.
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
						<div class="rounded-2xl border border-stone-200 bg-white p-4 shadow-2xs sm:p-5">
							<div class="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-stone-600">
								<span class="flex flex-wrap items-center gap-1.5">
									<span>Von <strong>{s.authorName}</strong></span>
									<span class="rounded-full bg-stone-100 px-2 py-0.5 font-medium text-stone-700">
										{s.direction === 'de-to-bs' ? 'Deutsch → Baseldütsch' : 'Baseldütsch → Deutsch'} ·
										{s.dialectStyle === 'traditional' ? 'Traditionell' : 'Modern'}
									</span>
									{#if s.entryId}
										<span class="rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-900">
											{s.notes.startsWith('[Variante]') ? 'Neue Variante' : 'Korrektur'} zu #{s.entryId}
										</span>
									{/if}
								</span>
								<span class="text-stone-400">#{s.id}</span>
							</div>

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
											value={s.dialectStyle === 'modern'
												? s.direction === 'de-to-bs'
													? s.proposedTranslation
													: s.sourceText
												: ''}
											placeholder="z. B. moderne Schreibweise"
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
											value={s.dialectStyle === 'traditional'
												? s.direction === 'de-to-bs'
													? s.proposedTranslation
													: s.sourceText
												: ''}
											placeholder="z. B. klassisches Baseldytsch"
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
						<div class="rounded-2xl border border-stone-200 bg-white p-4 shadow-2xs sm:p-5">
							<div class="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-stone-600">
								<span class="flex flex-wrap items-center gap-1.5">
									<span>Von <strong>{entry.authorName}</strong></span>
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
									<span class="rounded-full bg-stone-100 px-2 py-0.5 text-stone-600">Neu</span>
								{/if}
							</div>

							<form method="POST" action="?/moderateEntry" class="space-y-3">
								<input type="hidden" name="id" value={entry.id} />
								<input type="hidden" name="_styleControls" value="1" />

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
														title="Antippen, um «{v}» einzusetzen"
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
														title="Antippen, um «{v}» einzusetzen"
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
											Verifizieren ✓
										</button>
										<button
											type="submit"
											name="status"
											value="community"
											class="rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-xs font-semibold text-stone-800 hover:bg-stone-50 cursor-pointer"
										>
											In Community-Abstimmung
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

								<details class="rounded-xl bg-stone-50 px-3 py-2 text-xs text-stone-600">
									<summary class="cursor-pointer font-medium text-stone-700 select-none">
										Erweiterte Optionen
									</summary>
									<div class="mt-2.5 space-y-2 border-t border-stone-200 pt-2.5">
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
											<input type="checkbox" name="trainingApproved" checked />
											Bei Verifizierung für KI-Training freigeben
										</label>
										<label class="flex items-center gap-2">
											<input type="checkbox" name="includeInEval" />
											Stattdessen als reinen Testsatz speichern (kein KI-Training)
										</label>
										<div>
											<label class="mb-1 block font-medium text-stone-700" for="ent-sense-{entry.id}">
												Lesart / Wortart (optional)
											</label>
											<input
												id="ent-sense-{entry.id}"
												name="sense"
												type="text"
												value={entry.sense}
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
