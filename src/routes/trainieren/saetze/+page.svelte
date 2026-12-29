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
	<div class="flex justify-between text-sm font-medium">
		<a href="/trainieren" class="hover:underline">← Trainieren</a>
		{#if data.moderator}<a href="/admin/saetze" class="underline">Sätze prüfen</a>{/if}
	</div>
	<h1 class="mt-4 text-2xl font-extrabold tracking-tight">Satzwerkstatt</h1>
	<p class="mt-1 text-sm text-stone-600">
		Schreib, wie du in Basel sprichst. Zwei Personen prüfen deinen Beitrag vor der Freigabe fürs Sprachmodell.
	</p>
	{#if form?.done}<p role="status" class="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">
			Merci! Dein Beitrag zu {form.done} wartet auf Prüfung.
		</p>{/if}
	{#if !data.enabled}
		<p class="mt-5" role="status">Die Satzwerkstatt ist vorübergehend nicht verfügbar.</p>
	{:else}
		<div class="mt-5 flex flex-wrap justify-between gap-1 text-sm">
			<strong>{done} von {data.tasks.length} freigegeben</strong>
			<span class="text-stone-600">
				{data.tasks.length - open.length - done} in Prüfung · {open.length} offen
			</span>
		</div>
		<div class="mt-2 grid gap-2 sm:grid-cols-2" role="group" aria-label="Thema wählen">
			{#each topics as topic}
				{@const rows = data.tasks.filter((t) => t.topic === topic)}
				{@const first = rows.find((t) => t.status === 'open')}
				{@const n = rows.filter((t) => t.status === 'done').length}
				<button
					type="button"
					class="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-xl border border-hairline bg-white px-3 text-left text-sm font-medium hover:border-stone-400 aria-pressed:border-basel-red aria-pressed:bg-red-50 disabled:cursor-default disabled:text-stone-500"
					aria-pressed={task.topic === topic}
					disabled={!first}
					onclick={() => choose(first?.id ?? '')}
				>
					{topic}
					<span class="shrink-0 text-xs tabular-nums" aria-label="{n} von {rows.length} freigegeben">
						{n}/{rows.length}
					</span>
				</button>
			{/each}
		</div>
		{#if form?.error}<p role="alert" class="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-900">
				{form.error}
			</p>{/if}
		{#if !open.length}
			<p class="my-8 font-semibold">Alle Aufträge sind bearbeitet. Merci fürs Mitmachen!</p>
		{:else}
			{#key task.id}
				<form method="POST" class="mt-5 rounded-2xl border border-hairline bg-white p-4 shadow-2xs sm:p-6">
					<div class="flex flex-wrap items-center justify-between gap-2 text-sm">
						<label class="font-semibold">
							Auftrag
							<select
								name="task"
								value={task.id}
								class="ml-1 rounded-lg border border-hairline p-2 text-base"
								onchange={(e) => choose(e.currentTarget.value)}
							>
								{#each group as t}<option value={t.id}>{t.id}</option>{/each}
							</select>
						</label>
						{#if open.length > 1}<button
								type="button"
								class="chip"
								onclick={() => choose(open[(open.indexOf(task) + 1) % open.length].id)}
							>
								Anderer Auftrag →
							</button>{/if}
					</div>
					<h2 class="mt-4 text-lg leading-snug font-bold">{task.prompt}</h2>
					<p class="mt-1 text-sm text-stone-600">Ziel · {task.words} Wörter · {task.focus}</p>
					<p class="mt-4 text-sm">
						Beginne mit dem Original. Übersetze dann sinngleich und schreibe Hochdeutsch mit «ss» statt «ß».
						Bitte ohne KI, persönliche Angaben oder kopierte Texte.
					</p>
					{#each fields as field, i}
						<label class="mt-4 block text-sm font-semibold">
							{i === 0 ? 'Original' : 'Übersetzung'} · {labels[field]}
							<textarea
								name={field}
								rows="2"
								required
								maxlength="240"
								class="mt-1 block w-full rounded-xl border border-stone-300 p-3 text-base font-normal"
								value={drafts[task.id]?.[field] ??
									(form?.draft?.task === task.id ? form.draft[field as keyof typeof form.draft] : '')}
								oninput={(e) => {
									drafts[task.id] ??= {};
									drafts[task.id][field] = e.currentTarget.value;
								}}></textarea>
						</label>
					{/each}
					<p class="mt-1 text-xs text-stone-600">Je Feld mindestens 3 Wörter und höchstens 240 Zeichen.</p>
					<label class="mt-5 flex items-start gap-3 text-sm">
						<input
							class="mt-0.5 size-4 shrink-0 accent-basel-red"
							type="checkbox"
							name="license"
							value="yes"
							required
						/>Ich habe die Sätze selbst geschrieben und gebe sie zur Veröffentlichung unter CC BY-SA 4.0 frei.
					</label>
					<label class="mt-3 flex items-start gap-3 text-sm">
						<input
							class="mt-0.5 size-4 shrink-0 accent-basel-red"
							type="checkbox"
							name="training"
							value="yes"
							required
						/>Mein Beitrag darf für das Training von Übersetzungsmodellen verwendet werden.
					</label>
					<div class="mt-5 flex flex-wrap items-center justify-between gap-3">
						<a href="/datenschutz" target="_blank" class="text-xs underline">Datenschutz und Prüfablauf</a>
						<button class="action" disabled={!group.length}>Zur Prüfung senden</button>
					</div>
				</form>
			{/key}
		{/if}
		<a href="/api/corpus" download class="mt-5 inline-block text-sm underline">
			Freigegebene Sätze herunterladen (JSON)
		</a>
	{/if}
</section>
