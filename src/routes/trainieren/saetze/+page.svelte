<script lang="ts">
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
	const labels: Record<string, string> = {
		de: 'Hochdeutsch',
		modern: 'Modernes Baseldütsch',
		traditional: 'Traditionelles Baseldytsch'
	};
	const topics = $derived([...new Set(data.tasks.map((t) => t.topic))]);
	const open = $derived(data.tasks.filter((t) => t.status === 'open'));
	const done = $derived(data.tasks.filter((t) => t.status === 'done').length);
	const inReview = $derived(data.tasks.length - open.length - done);
	const progressPct = $derived(data.tasks.length ? Math.round((done / data.tasks.length) * 100) : 0);
	let selected = $state('');
	const task = $derived(
		open.find((t) => t.id === (selected || form?.draft?.task)) ?? open[0] ?? data.tasks[0]
	);
	const group = $derived(open.filter((t) => t.topic === task.topic));
	const fields = $derived(task.first === 'de' ? ['de', 'modern', 'traditional'] : [task.first, 'de']);
	let drafts = $state<Record<string, Record<string, string>>>({});
	function choose(id: string) {
		selected = id;
	}
</script>

<svelte:head><title>Satzwerkstatt · Bebbisch.ch</title></svelte:head>

<section class="mx-auto max-w-3xl px-4 pt-5 pb-20 sm:px-6 sm:pt-8">
	<div class="flex items-center justify-between gap-2 text-xs font-semibold text-stone-600">
		<a href="/trainieren" class="inline-flex min-h-8 items-center gap-1 transition hover:text-basel-ink">
			← Zurück zu Trainieren
		</a>
		{#if data.moderator}
			<a
				href="/admin/saetze"
				class="rounded-xl border border-hairline bg-white px-3 py-1.5 text-basel-ink shadow-2xs transition hover:bg-surface-subtle"
			>
				Sätze prüfen →
			</a>
		{/if}
	</div>

	<div class="mt-3">
		<h1 class="text-xl font-extrabold tracking-tight text-basel-ink sm:text-2xl">Satzwerkstatt</h1>
		<p class="mt-1 text-xs leading-relaxed text-stone-600 sm:text-sm">
			Schreib, wie du in Basel sprichst. Zwei unabhängige Personen prüfen jeden Beitrag vor der Freigabe fürs
			Sprachmodell.
		</p>
	</div>

	{#if form?.done}
		<div
			role="status"
			class="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
		>
			Merci! Dein Beitrag zu <strong>{form.done}</strong> wartet jetzt auf unabhängige Prüfung.
		</div>
	{/if}

	{#if !data.enabled}
		<div class="mt-5 rounded-2xl border border-hairline bg-white p-6 text-sm text-stone-600" role="status">
			Die Satzwerkstatt ist in dieser Umgebung vorübergehend nicht verfügbar.
		</div>
	{:else}
		<div class="mt-5 rounded-2xl border border-hairline bg-white px-4 py-3 shadow-2xs">
			<div class="flex flex-wrap items-center justify-between gap-2 text-xs">
				<strong class="font-semibold text-basel-ink tabular-nums">
					{done} von {data.tasks.length} Sätzen freigegeben
				</strong>
				<span class="text-stone-600 tabular-nums">
					{inReview} in Prüfung · {open.length} offen
				</span>
			</div>
			<div class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle">
				<div
					class="h-full rounded-full bg-basel-ink transition-all duration-300"
					style="width: {progressPct}%"
				></div>
			</div>
		</div>

		<div class="mt-3 grid gap-2 sm:grid-cols-2" role="group" aria-label="Thema wählen">
			{#each topics as topic}
				{@const rows = data.tasks.filter((t) => t.topic === topic)}
				{@const first = rows.find((t) => t.status === 'open')}
				{@const n = rows.filter((t) => t.status === 'done').length}
				<button
					type="button"
					class="flex min-h-10 cursor-pointer items-center justify-between gap-2 rounded-xl border border-hairline bg-white px-3.5 text-left text-xs font-semibold transition hover:border-stone-400 aria-pressed:border-basel-red aria-pressed:bg-red-50 disabled:cursor-default disabled:opacity-50 sm:text-sm"
					aria-pressed={task.topic === topic}
					disabled={!first}
					onclick={() => choose(first?.id ?? '')}
				>
					<span class="truncate">{topic}</span>
					<span
						class="shrink-0 rounded-full bg-paper px-2 py-0.5 text-[11px] text-stone-600 tabular-nums"
						aria-label="{n} von {rows.length} freigegeben"
					>
						{n}/{rows.length}
					</span>
				</button>
			{/each}
		</div>

		{#if form?.error}
			<p
				role="alert"
				class="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-900 sm:text-sm"
			>
				{form.error}
			</p>
		{/if}

		{#if !open.length}
			<div class="my-6 rounded-2xl border border-hairline bg-white p-8 text-center shadow-2xs">
				<p class="text-base font-bold text-basel-ink">Alle Aufträge sind bearbeitet!</p>
				<p class="mt-1 text-xs text-stone-600">Merci fürs Mitmachen – die restlichen Sätze sind aktuell in Prüfung.</p>
			</div>
		{:else}
			{#key task.id}
				<form method="POST" class="mt-5 rounded-3xl border border-hairline bg-white p-5 shadow-2xs sm:p-6">
					<div class="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3 text-xs">
						<label class="inline-flex items-center gap-2 font-semibold text-stone-700">
							<span>Auftrag</span>
							<select
								name="task"
								value={task.id}
								class="rounded-lg border border-hairline bg-paper px-2.5 py-1.5 text-xs font-semibold text-basel-ink"
								onchange={(e) => choose(e.currentTarget.value)}
							>
								{#each group as t}<option value={t.id}>{t.id}</option>{/each}
							</select>
						</label>
						{#if open.length > 1}
							<button
								type="button"
								class="chip !min-h-8 !px-3 !text-xs"
								onclick={() => choose(open[(open.indexOf(task) + 1) % open.length].id)}
							>
								Anderer Auftrag →
							</button>
						{/if}
					</div>

					<h2 class="mt-4 text-lg leading-snug font-bold text-basel-ink sm:text-xl">{task.prompt}</h2>
					<p class="mt-1 text-xs font-medium text-stone-500">Ziel: {task.words} Wörter · {task.focus}</p>
					<p class="mt-3 rounded-xl bg-paper px-3.5 py-2.5 text-xs leading-relaxed text-stone-700">
						Beginne mit dem Original. Übersetze dann sinngleich und schreibe Hochdeutsch mit «ss» statt «ß» –
						bitte selbst formuliert (ohne KI, persönliche Daten oder kopierte Texte).
					</p>

					<div class="mt-4 space-y-3.5">
						{#each fields as field, i}
							<label class="block text-xs font-semibold {field === 'traditional' ? 'text-basel-red' : 'text-basel-ink'}">
								<span>{i === 0 ? '1. Original' : `${i + 1}. Übersetzung`} · {labels[field]}</span>
								<textarea
									name={field}
									rows="2"
									required
									maxlength="240"
									placeholder="Mindestens 3 Wörter …"
									class="mt-1.5 block w-full rounded-xl border border-hairline bg-paper/40 p-3 text-base font-normal text-basel-ink transition focus:border-basel-ink focus:bg-white focus:outline-none"
									value={drafts[task.id]?.[field] ??
										(form?.draft?.task === task.id ? form.draft[field as keyof typeof form.draft] : '')}
									oninput={(e) => {
										drafts[task.id] ??= {};
										drafts[task.id][field] = e.currentTarget.value;
									}}
								></textarea>
							</label>
						{/each}
					</div>
					<p class="mt-1.5 text-[11px] text-stone-500">Je Feld mindestens 3 Wörter und höchstens 240 Zeichen.</p>

					<div class="mt-4 space-y-2.5 border-t border-hairline pt-4">
						<label class="flex items-start gap-2.5 text-xs leading-relaxed text-stone-700">
							<input
								class="mt-0.5 size-4 shrink-0 rounded accent-basel-red"
								type="checkbox"
								name="license"
								value="yes"
								required
							/>
							<span>
								Ich habe die Sätze selbst geschrieben und gebe sie zur Veröffentlichung unter
								<strong class="font-semibold text-basel-ink">CC BY-SA 4.0</strong> frei.
							</span>
						</label>
						<label class="flex items-start gap-2.5 text-xs leading-relaxed text-stone-700">
							<input
								class="mt-0.5 size-4 shrink-0 rounded accent-basel-red"
								type="checkbox"
								name="training"
								value="yes"
								required
							/>
							<span>Mein Beitrag darf für das Training offener Übersetzungsmodelle verwendet werden.</span>
						</label>
					</div>

					<div class="mt-5 flex flex-wrap items-center justify-between gap-3">
						<a href="/datenschutz" target="_blank" class="text-xs text-stone-600 underline hover:text-basel-ink">
							Datenschutz &amp; Prüfablauf
						</a>
						<button class="action" disabled={!group.length}>Zur Prüfung senden →</button>
					</div>
				</form>
			{/key}
		{/if}

		<div class="mt-6 text-right">
			<a href="/api/corpus" download class="text-xs font-medium text-stone-600 underline hover:text-basel-ink">
				Freigegebene Sätze herunterladen (JSON) ↓
			</a>
		</div>
	{/if}
</section>
