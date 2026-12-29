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
	const reasons: Record<string, string> = {
		meaning: 'Bedeutung',
		style: 'Sprachform',
		privacy: 'Datenschutz'
	};
	const names: Record<string, string> = { de: 'Hochdeutsch', modern: 'Modern', traditional: 'Traditionell' };
</script>

<svelte:head><title>Sätze prüfen · Bebbisch.ch</title></svelte:head>
<section class="mx-auto max-w-3xl px-4 pt-6 pb-20">
	<a href="/admin" class="text-sm underline">← Moderation</a>
	<h1 class="mt-4 text-2xl font-bold">Sätze prüfen</h1>
	<p class="mt-2 text-sm text-stone-600">
		Zwei übereinstimmende Urteile entscheiden. Bei Uneinigkeit prüft eine dritte Person. Ein
		Datenschutzhinweis sperrt den Satz sofort.
	</p>
	{#if form?.error}<p role="alert" class="mt-4 text-red-800">{form.error}</p>{:else if form?.success}<p
			role="status"
			class="mt-4 text-emerald-800"
		>
			Entscheidung gespeichert.
		</p>{/if}
	{#each data.rows as row (row.id)}
		<article class="mt-5 rounded-2xl border border-hairline bg-white p-5">
			<strong class="text-sm">{row.task.id} · {states[row.phase]}</strong>
			<h2 class="mt-2 text-lg font-bold">{row.task.prompt}</h2>
			<p class="text-sm text-stone-600">{row.task.focus} · {row.task.words} Wörter</p>
			<dl>
				{#each ['de', 'modern', 'traditional'] as key}
					{@const value = row[key as 'de' | 'modern' | 'traditional']}
					{#if value}<dt class="mt-3 text-xs font-semibold text-stone-600">
							{names[key]}{row.task.first === key ? ' · Original' : ''}
						</dt>
						<dd class="wrap-anywhere">{value}</dd>{/if}
				{/each}
			</dl>
			{#if row.phase === 'blocked'}<p class="mt-3 text-red-800">
					{row.reasons.map((r) => reasons[r]).join(' · ')}
				</p>{/if}
			{#if row.phase !== 'waiting' && row.phase !== 'own'}
				<form method="POST" class="mt-5 grid justify-items-start gap-3 border-t border-hairline pt-4 text-sm">
					<input type="hidden" name="id" value={row.id} />
					{#if row.phase === 'review'}
						<label class="flex items-start gap-2">
							<input type="checkbox" name="confirmed" value="yes" class="mt-1" />Ich habe Aufgabe, Bedeutung,
							Sprachform und Datenschutz unabhängig geprüft und war am Text nicht beteiligt.
						</label>
						<div class="flex flex-wrap gap-2">
							<button name="action" value="ok" class="action">Stimmt</button>
							{#each Object.entries(reasons) as [action, label]}<button
									name="action"
									value={action}
									class="chip"
								>
									{label} beanstanden
								</button>{/each}
						</div>
					{:else}
						<label class="flex items-start gap-2">
							<input type="checkbox" name="confirmed" value="yes" required class="mt-1" />
							{row.phase === 'ready'
								? 'Ich bestätige die Veröffentlichung und Trainingsfreigabe nach zwei positiven Prüfungen.'
								: 'Ich lösche Beitrag und Prüfungen endgültig. Der Auftrag wird erneut geöffnet.'}
						</label>
						<button
							class="action"
							name="action"
							value={row.phase === 'ready' ? 'release' : row.phase === 'blocked' ? 'discard' : 'withdraw'}
						>
							{row.phase === 'ready' ? 'Freigeben' : row.phase === 'blocked' ? 'Verwerfen' : 'Zurückziehen'}
						</button>
					{/if}
				</form>
			{/if}
		</article>
	{:else}<p class="mt-6">Keine Beiträge vorhanden.</p>{/each}
</section>
