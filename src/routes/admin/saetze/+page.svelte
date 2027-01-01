<script lang="ts">
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();

	const states = {
		own: 'Eigener Beitrag',
		review: 'Unabhängig prüfen',
		waiting: 'Weitere Prüfung ausstehend',
		ready: 'Zur Freigabe bereit',
		blocked: 'Gesperrt',
		released: 'Veröffentlicht'
	};

	const phaseBadge: Record<keyof typeof states, string> = {
		own: 'bg-stone-100 text-stone-700',
		review: 'bg-amber-50 text-amber-900 border border-amber-200/80',
		waiting: 'bg-stone-100 text-stone-600',
		ready: 'bg-emerald-50 text-emerald-800 border border-emerald-200/80',
		blocked: 'bg-rose-50 text-rose-800 border border-rose-200',
		released: 'bg-sky-50 text-sky-900'
	};

	const reasons: Record<string, string> = {
		meaning: 'Bedeutung',
		style: 'Sprachform',
		privacy: 'Datenschutz'
	};

	const names: Record<string, string> = {
		de: 'Hochdeutsch',
		modern: 'Modernes Baseldütsch',
		traditional: 'Traditionelles Baseldytsch'
	};
</script>

<svelte:head><title>Sätze prüfen · Bebbisch.ch</title></svelte:head>

<section class="mx-auto max-w-3xl px-4 pt-6 pb-20 sm:px-6 sm:py-10">
	<a
		href="/admin"
		class="inline-flex min-h-8 items-center gap-1 text-xs font-semibold text-stone-600 transition hover:text-basel-ink"
	>
		← Zurück zur Moderation
	</a>

	<h1 class="mt-2 text-2xl font-extrabold tracking-tight text-basel-ink">Satzwerkstatt prüfen</h1>
	<p class="mt-1 text-sm text-stone-600">
		Zwei übereinstimmende Urteile entscheiden. Bei Uneinigkeit prüft eine dritte Person. Ein Datenschutzhinweis
		sperrt den Satz sofort.
	</p>

	{#if form?.error}
		<div
			role="alert"
			class="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
		>
			{form.error}
		</div>
	{:else if form?.success}
		<div
			role="status"
			class="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
		>
			Entscheidung gespeichert.
		</div>
	{/if}

	<div class="mt-5 space-y-4">
		{#each data.rows as row (row.id)}
			<article class="rounded-2xl border border-hairline bg-white p-4 shadow-2xs sm:p-5">
				<div class="flex flex-wrap items-center justify-between gap-2 text-xs">
					<span class="font-bold text-stone-700">Auftrag {row.task.id}</span>
					<span class="rounded-full px-2.5 py-0.5 font-semibold {phaseBadge[row.phase]}">
						{states[row.phase]}
					</span>
				</div>

				<h2 class="mt-2.5 text-base font-bold text-basel-ink sm:text-lg">{row.task.prompt}</h2>
				<p class="mt-0.5 text-xs text-stone-500">{row.task.focus} · Ziel: {row.task.words} Wörter</p>

				<dl class="mt-3.5 space-y-2">
					{#each ['de', 'modern', 'traditional'] as key}
						{@const value = row[key as 'de' | 'modern' | 'traditional']}
						{#if value}
							<div class="rounded-xl bg-paper/80 px-3.5 py-2.5">
								<dt
									class="text-[11px] font-semibold uppercase tracking-wide {key === 'traditional'
										? 'text-basel-red'
										: 'text-stone-500'}"
								>
									{names[key]}{row.task.first === key ? ' · Original' : ''}
								</dt>
								<dd class="mt-0.5 text-sm font-medium text-basel-ink [overflow-wrap:anywhere]">{value}</dd>
							</div>
						{/if}
					{/each}
				</dl>

				{#if row.phase === 'blocked' || row.disputed}
					<p class="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
						{row.disputed ? 'Uneiniges Urteil (1 : 1) · Beanstandet:' : 'Beanstandet:'}
						{row.reasons.map((r) => reasons[r]).join(' · ')}
					</p>
				{/if}

				{#if (row.phase !== 'waiting' || row.disputed) && row.phase !== 'own'}
					<form method="POST" class="mt-4 space-y-3 border-t border-hairline pt-3.5 text-xs sm:text-sm">
						<input type="hidden" name="id" value={row.id} />
						{#if row.phase === 'review'}
							<label class="flex items-start gap-2.5 text-xs leading-relaxed text-stone-700">
								<input type="checkbox" name="confirmed" value="yes" class="mt-0.5 size-4 shrink-0 rounded accent-basel-ink" />
								<span>
									Ich habe Aufgabe, Bedeutung, Sprachform und Datenschutz unabhängig geprüft und war am Text
									nicht beteiligt.
								</span>
							</label>
							<div class="flex flex-wrap gap-2">
								<button
									name="action"
									value="ok"
									class="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
								>
									Stimmt ✓
								</button>
								{#each Object.entries(reasons) as [action, label]}
									<button name="action" value={action} class="chip !min-h-9 !px-3 !text-xs">
										{label} beanstanden
									</button>
								{/each}
							</div>
						{:else}
							<label class="flex items-start gap-2.5 text-xs leading-relaxed text-stone-700">
								<input
									type="checkbox"
									name="confirmed"
									value="yes"
									required
									class="mt-0.5 size-4 shrink-0 rounded accent-basel-ink"
								/>
								<span>
									{row.phase === 'ready'
										? 'Ich bestätige die Veröffentlichung und Trainingsfreigabe nach zwei positiven Prüfungen.'
										: row.disputed
											? 'Keine dritte Prüfung abwarten: Beitrag verwerfen und Auftrag für eine neue Einreichung öffnen.'
											: 'Ich lösche Beitrag und Prüfungen endgültig. Der Auftrag wird erneut geöffnet.'}
								</span>
							</label>
							<button
								class="action !min-h-9 !text-xs"
								name="action"
								value={row.phase === 'ready' ? 'release' : row.phase === 'blocked' || row.disputed ? 'discard' : 'withdraw'}
							>
								{row.phase === 'ready'
									? 'Veröffentlichen ✓'
									: row.phase === 'blocked' || row.disputed
										? 'Endgültig verwerfen'
										: 'Zurückziehen'}
							</button>
						{/if}
					</form>
				{/if}
			</article>
		{:else}
			<div class="rounded-2xl border border-dashed border-stone-300 bg-white p-8 text-center text-sm text-stone-600">
				Aktuell warten keine Beiträge aus der Satzwerkstatt auf Prüfung.
			</div>
		{/each}
	</div>
</section>
