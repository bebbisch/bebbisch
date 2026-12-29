<script lang="ts">
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();
</script>

<svelte:head>
	<title>Moderation – Bebbisch.ch</title>
</svelte:head>

<section class="mx-auto max-w-5xl px-4 py-10 sm:px-6">
	<div class="mb-8 flex flex-wrap items-center justify-between gap-4">
		<div>
			<h1 class="text-2xl font-extrabold tracking-tight text-stone-900 sm:text-3xl">Community-Moderation</h1>
			<p class="mt-1 text-sm text-stone-600">
				Datenschutz-Prüfung &amp; Freigabe für die öffentliche Community-Abstimmung (Cloudron OIDC).
			</p>
		</div>

		{#if data.user}
			<div class="flex flex-wrap items-center gap-3">
				{#if data.user.isModerator}
					<a
						data-sveltekit-reload
						href="/api/export?format=eval-jsonl&status=verified"
						class="rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50 transition"
					>
						Testsatz-Sammlung (JSONL) ↓
					</a>
				{/if}
				<span class="rounded-full bg-stone-100 px-3 py-1.5 text-xs font-medium text-stone-700">
					Angemeldet als <strong>{data.user.name}</strong>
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
				Um neue Vorschläge auf Datenschutz zu prüfen und für die Community freizugeben, melde dich mit deinem <strong>
					{data.providerName}
				</strong>-Konto an. Wer moderieren darf, steuerst du direkt im Cloudron Dashboard unter
				<em>App → Users</em>.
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
					Mit {data.providerName} anmelden (OIDC)
				</a>
			{:else}
				<div
					class="mx-auto mt-5 max-w-md rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
				>
					Cloudron OIDC ist in dieser Umgebung noch nicht aktiv (lokaler Entwicklungsmodus oder OIDC-Addon noch
					nicht aktiviert).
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
			<div class="mb-6 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
				{form.message}
			</div>
		{/if}
		{#if form?.error}
			<div class="mb-6 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
				{form.error}
			</div>
		{/if}

		<a href="/admin/saetze" class="chip mb-5">Satzwerkstatt prüfen →</a>
		<!-- Stats -->
		<div class="mb-8 grid gap-4 sm:grid-cols-3">
			<div class="rounded-2xl border border-stone-200 bg-white p-4">
				<div class="text-xs font-medium text-stone-600">Wartende Vorschläge</div>
				<div class="mt-1 text-2xl font-extrabold text-stone-900">{data.pendingSuggestions.length}</div>
			</div>
			<div class="rounded-2xl border border-stone-200 bg-white p-4">
				<div class="text-xs font-medium text-stone-600">Wartende / gemeldete Einträge</div>
				<div class="mt-1 text-2xl font-extrabold text-stone-900">{data.pendingEntries.length}</div>
			</div>
			<div class="rounded-2xl border border-stone-200 bg-white p-4">
				<div class="text-xs font-medium text-stone-600">Öffentliche Glossar-Einträge</div>
				<div class="mt-1 text-2xl font-extrabold text-stone-900">{data.publicCount}</div>
			</div>
		</div>

		<!-- Pending Suggestions -->
		<div class="mb-10">
			<h2 class="mb-3 text-lg font-bold text-stone-900">
				Verbesserungsvorschläge ({data.pendingSuggestions.length})
			</h2>

			{#if data.pendingSuggestions.length === 0}
				<div
					class="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-center text-sm text-stone-600"
				>
					Keine offenen Verbesserungsvorschläge. Alles sauber!
				</div>
			{:else}
				<div class="space-y-4">
					{#each data.pendingSuggestions as s (s.id)}
						<div class="rounded-2xl border border-stone-200 bg-white p-5 shadow-2xs">
							<div class="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-stone-600">
								<span>
									Von <strong>{s.authorName}</strong> · Richtung: <code>{s.direction}</code> · Stil:
									<code>{s.dialectStyle}</code>
								</span>
								<span>#{s.id}</span>
							</div>

							<form method="POST" action="?/approveSuggestion" class="space-y-3">
								<label class="block">Lesart / Wortart <input class="border" name="sense" /></label>
								<label class="block">
									<input type="checkbox" name="trainingApproved" /> Alle Formen nach redaktioneller Prüfung für Training
									freigeben
								</label>
								<label class="block">
									<input type="checkbox" name="includeInEval" /> Als Regressionstest vormerken (nur ohne Training)
								</label>
								<input type="hidden" name="id" value={s.id} />
								{#if s.entryId}<span>
										Bezug auf Eintrag Nr. {s.entryId} · {s.notes.startsWith('[Variante]')
											? 'Variante'
											: 'Korrektur'}
									</span>{/if}

								<div class="grid gap-3 md:grid-cols-3">
									<div>
										<label class="mb-1 block text-xs font-semibold text-stone-700" for="sug-de-{s.id}">
											Hochdeutsch
										</label>
										<input
											id="sug-de-{s.id}"
											name="de"
											aria-label="Hochdeutsch"
											type="text"
											required
											value={s.direction === 'de-to-bs' ? s.sourceText : s.proposedTranslation}
											class="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm"
										/>
									</div>
									<div>
										<label class="mb-1 block text-xs font-semibold text-stone-700" for="sug-mod-{s.id}">
											Modernes Baseldütsch
											{#if s.direction === 'de-to-bs' && s.dialectStyle === 'traditional'}
												<span class="font-normal text-stone-600">(fehlt im Vorschlag)</span>
											{/if}
										</label>
										<input
											id="sug-mod-{s.id}"
											name="bsModern"
											aria-label="Modern"
											type="text"
											value={s.dialectStyle === 'modern'
												? s.direction === 'de-to-bs'
													? s.proposedTranslation
													: s.sourceText
												: ''}
											placeholder="Moderne Form ergänzen..."
											class="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm"
										/>
									</div>
									<div>
										<label class="mb-1 block text-xs font-semibold text-stone-700" for="sug-trad-{s.id}">
											Traditionelles Baseldytsch
											{#if s.direction === 'de-to-bs' && s.dialectStyle === 'modern'}
												<span class="font-normal text-stone-600">(fehlt im Vorschlag)</span>
											{/if}
										</label>
										<input
											id="sug-trad-{s.id}"
											name="bsTraditional"
											aria-label="Traditionell"
											type="text"
											value={s.dialectStyle === 'traditional'
												? s.direction === 'de-to-bs'
													? s.proposedTranslation
													: s.sourceText
												: ''}
											placeholder="Traditionelle Form ergänzen..."
											class="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm"
										/>
									</div>
								</div>

								<div>
									<label class="mb-1 block text-xs font-semibold text-stone-700" for="sug-notes-{s.id}">
										Hinweis / Grammatik
									</label>
									<input
										id="sug-notes-{s.id}"
										name="notes"
										aria-label="Hinweis"
										type="text"
										value={s.notes}
										class="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm"
									/>
								</div>

								<div class="flex flex-wrap items-center justify-between gap-2 pt-2">
									<div class="flex flex-wrap gap-2">
										<button
											type="submit"
											name="targetStatus"
											value="community"
											class="rounded-xl bg-stone-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-stone-800 cursor-pointer"
										>
											Für Community-Abstimmung freigeben
										</button>
										<button
											type="submit"
											name="targetStatus"
											value="verified"
											class="rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
										>
											Direkt verifizieren ✓
										</button>
									</div>

									<button
										type="submit"
										formaction="?/deleteSuggestion"
										formnovalidate
										class="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
									>
										Dauerhaft löschen
									</button>
								</div>
							</form>
						</div>
					{/each}
				</div>
			{/if}
		</div>

		<!-- Pending / Flagged Entries -->
		<div>
			<h2 class="mb-3 text-lg font-bold text-stone-900">
				Wartende &amp; gemeldete Glossar-Einträge ({data.pendingEntries.length})
			</h2>

			{#if data.pendingEntries.length === 0}
				<div
					class="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-center text-sm text-stone-600"
				>
					Keine wartenden oder gemeldeten Einträge.
				</div>
			{:else}
				<div class="space-y-4">
					{#each data.pendingEntries as entry (entry.id)}
						<div class="rounded-2xl border border-stone-200 bg-white p-5 shadow-2xs">
							<div class="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-stone-600">
								<span class="flex flex-wrap items-center gap-1.5">
									<span>Von <strong>{entry.authorName}</strong> · Status: <code>{entry.status}</code></span>
									{#if entry.grammarTags.includes('ki-korrektur')}
										<span class="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">
											KI-Korrektur
										</span>
									{/if}
									{#if entry.grammarTags.includes('trainieren')}
										<span class="rounded-full bg-sky-100 px-2 py-0.5 font-semibold text-sky-900">
											/trainieren
										</span>
									{/if}
									{#if entry.grammarTags.includes('modern-native')}
										<span class="rounded-full bg-stone-100 px-2 py-0.5 font-medium text-stone-600">
											nur Modern eingegeben
										</span>
									{:else if entry.grammarTags.includes('trad-native')}
										<span class="rounded-full bg-rose-50 px-2 py-0.5 font-medium text-rose-700">
											nur Traditionell eingegeben
										</span>
									{/if}
								</span>
								{#if entry.flags > 0}
									<span class="rounded-full bg-rose-100 px-2.5 py-0.5 font-semibold text-rose-800">
										⚑ {entry.flags}× gemeldet
									</span>
								{/if}
							</div>

							<form method="POST" action="?/moderateEntry" class="space-y-3">
								<label class="block">
									Lesart / Wortart <input class="border" name="sense" value={entry.sense} />
								</label>
								<fieldset class="flex flex-wrap gap-3">
									<legend>Redaktionell geprüfte Formen samt Varianten</legend>
									<label><input type="checkbox" name="reviewedStyle" value="modern" /> Modern</label>
									<label><input type="checkbox" name="reviewedStyle" value="traditional" /> Traditionell</label>
								</fieldset>
								<label class="block">
									<input type="checkbox" name="trainingApproved" /> Alle Formen nach redaktioneller Prüfung für Training
									freigeben
								</label>
								<label class="block">
									<input type="checkbox" name="includeInEval" /> Als Regressionstest vormerken (nur ohne Training)
								</label>
								<input type="hidden" name="id" value={entry.id} />

								<div class="grid gap-3 md:grid-cols-3">
									<input
										name="de"
										aria-label="Hochdeutsch"
										type="text"
										required
										value={entry.de}
										class="rounded-xl border border-stone-200 px-3 py-2 text-sm"
									/>
									<input
										name="bsModern"
										aria-label="Modern"
										type="text"
										value={entry.bsModern}
										class="rounded-xl border border-stone-200 px-3 py-2 text-sm"
									/>
									<input
										name="bsTraditional"
										aria-label="Traditionell"
										type="text"
										value={entry.bsTraditional}
										class="rounded-xl border border-stone-200 px-3 py-2 text-sm"
									/>
								</div>

								<input
									name="notes"
									aria-label="Hinweis"
									type="text"
									value={entry.notes}
									placeholder="Hinweis / Grammatik"
									class="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm"
								/>

								{#if entry.variantsModern.length > 0 || entry.variantsTraditional.length > 0}
									<div class="flex flex-wrap items-center gap-1.5 text-xs text-stone-600">
										<span class="font-semibold text-stone-600">Varianten:</span>
										{#each entry.variantsModern as v}
											<span class="rounded-full bg-stone-100 px-2.5 py-0.5">{v}</span>
										{/each}
										{#each entry.variantsTraditional as v}
											<span class="rounded-full bg-rose-50 px-2.5 py-0.5 text-rose-700">{v}</span>
										{/each}
									</div>
								{/if}

								<div class="flex flex-wrap items-center justify-between gap-2 pt-2">
									<div class="flex flex-wrap gap-2">
										<button
											type="submit"
											name="status"
											value="community"
											class="rounded-xl bg-stone-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-stone-800 cursor-pointer"
										>
											Für Community-Abstimmung freigeben
										</button>
										<button
											type="submit"
											name="status"
											value="verified"
											class="rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
										>
											Verifizieren ✓
										</button>
									</div>

									<button
										type="submit"
										formaction="?/deleteEntry"
										formnovalidate
										class="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
									>
										Dauerhaft löschen
									</button>
								</div>
							</form>
						</div>
					{/each}
				</div>
			{/if}
		</div>
	{/if}
</section>
