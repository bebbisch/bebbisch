<script lang="ts">
	import type { GlossaryLikeEntry, DialectStyle } from '$lib/shared/offlineTranslator';
	import { reviewLabel, reviewOf, forms, primary } from '$lib/shared/lexicon';
	import { voteKey } from '$lib/browser/dictionary';

	type Entry = GlossaryLikeEntry;
	let {
		entry,
		votes,
		flagged,
		isModerator = false,
		onVote,
		onFlag,
		onTryTranslate,
		onAddVariant,
		onCorrect
	}: {
		entry: Entry;
		votes: Record<string, 'up' | 'down'>;
		flagged?: boolean;
		isModerator?: boolean;
		onVote: (id: number, style: DialectStyle, value: string, vote: 'up' | 'down') => void;
		onFlag: (id: number) => void;
		onTryTranslate: (entry: Entry) => void;
		onAddVariant: (entry: Entry) => void;
		onCorrect: (entry: Entry) => void;
	} = $props();

	const styles = ['modern', 'traditional'] as const;
	let copiedValue = $state('');
	let copyError = $state('');

	async function copy(value: string) {
		copyError = '';
		try {
			await navigator.clipboard.writeText(value);
			copiedValue = value;
			setTimeout(() => {
				if (copiedValue === value) copiedValue = '';
			}, 2000);
		} catch {
			copyError = 'Bitte Text direkt markieren und kopieren.';
		}
	}
</script>

<details
	class="group rounded-2xl border border-hairline bg-white p-4 text-sm shadow-2xs transition hover:border-stone-300 [overflow-wrap:anywhere]"
>
	<summary class="flex items-start justify-between gap-3">
		<div class="grid min-w-0 flex-1 gap-2.5 sm:grid-cols-3 sm:gap-4">
			<div class="min-w-0">
				<span class="font-bold text-basel-ink">{entry.de}</span>
				{#if entry.entryType === 'idiom'}
					<span class="ml-1.5 inline-block rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900">
						Ausdruck
					</span>
				{/if}
			</div>

			<div class="grid grid-cols-2 gap-3 sm:col-span-2">
				{#each styles as style}
					{@const v = primary(entry, style)}
					{@const rev = v ? reviewOf(entry, style, v) : 'open'}
					<div class="min-w-0">
						<span
							class="block text-[11px] font-semibold uppercase tracking-wide {style === 'traditional'
								? 'text-basel-red'
								: 'text-stone-500'}"
						>
							{style === 'modern' ? 'Modern' : 'Traditionell'}
							{#if v && rev === 'editorial'}
								<span class="ml-0.5 text-emerald-700" title="Redaktionell geprüft">✓</span>
							{/if}
						</span>
						{#if v}
							<strong class="mt-0.5 block font-semibold text-basel-ink">{v}</strong>
						{:else}
							<span class="mt-0.5 block text-xs italic text-stone-400">Noch offen</span>
						{/if}
					</div>
				{/each}
			</div>
		</div>

		<span
			aria-hidden="true"
			class="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-stone-400 transition group-hover:bg-surface-subtle group-hover:text-basel-ink group-open:rotate-180"
		>
			<svg class="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
				<path
					fill-rule="evenodd"
					d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
					clip-rule="evenodd"
				/>
			</svg>
		</span>
	</summary>

	<div class="mt-4 space-y-3 border-t border-hairline pt-4">
		<div class="space-y-2">
			{#each styles as style}
				{#each [...new Set(forms(entry, style))] as value}
					{@const voted = votes[voteKey(entry.id, style, value)]}
					{@const rev = reviewOf(entry, style, value)}
					<div
						class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-hairline/70 bg-paper/70 px-3 py-2.5"
					>
						<div class="min-w-0">
							<div class="flex flex-wrap items-center gap-1.5 text-xs">
								<span
									class="font-semibold {style === 'traditional' ? 'text-basel-red' : 'text-stone-600'}"
								>
									{style === 'modern' ? 'Modern' : 'Traditionell'}
								</span>
								<span class="text-stone-300">·</span>
								<span
									class="rounded-full px-2 py-0.5 text-[11px] font-medium {rev === 'editorial'
										? 'bg-emerald-50 text-emerald-800'
										: rev === 'community'
											? 'bg-sky-50 text-sky-900'
											: 'bg-stone-100 text-stone-600'}"
								>
									{reviewLabel[rev]}
								</span>
							</div>
							<strong class="mt-0.5 block text-sm font-semibold text-basel-ink">{value}</strong>
						</div>

						<div class="flex flex-wrap items-center gap-1.5">
							<button type="button" class="chip !min-h-8 !px-2.5 !py-1 !text-xs" onclick={() => copy(value)}>
								{copiedValue === value ? 'Kopiert ✓' : 'Kopieren'}
							</button>
							{#if voted}
								<span class="rounded-lg bg-stone-100 px-2.5 py-1 text-xs font-medium text-stone-600">
									{voted === 'up' ? 'Zugestimmt ✓' : 'Abgestimmt'}
								</span>
							{:else}
								<button
									type="button"
									class="chip !min-h-8 !px-2.5 !py-1 !text-xs"
									onclick={() => onVote(entry.id, style, value, 'up')}
								>
									Stimmt
								</button>
								<button
									type="button"
									class="chip !min-h-8 !px-2.5 !py-1 !text-xs text-stone-600"
									onclick={() => onVote(entry.id, style, value, 'down')}
								>
									Passt nicht
								</button>
							{/if}
						</div>
					</div>
				{/each}
			{/each}
		</div>

		{#if copyError}
			<p aria-live="polite" class="text-xs text-amber-800">{copyError}</p>
		{/if}

		{#if entry.notes}
			<p class="text-xs leading-relaxed text-stone-600">{entry.notes}</p>
		{/if}

		{#if entry.grammarTags.includes('unclassified')}
			<p class="text-xs text-stone-500">
				Historischer Quellenbeleg ohne getrennte Zuordnung zu Modern / Traditionell.
			</p>
		{/if}

		<div class="flex flex-wrap items-center justify-between gap-2 border-t border-hairline/70 pt-3">
			<div class="flex flex-wrap gap-1.5">
				<button type="button" class="chip !min-h-8 !px-3 !text-xs" onclick={() => onTryTranslate(entry)}>
					Übersetzen ↗
				</button>
				<button type="button" class="chip !min-h-8 !px-3 !text-xs" onclick={() => onAddVariant(entry)}>
					+ Variante
				</button>
				<button type="button" class="chip !min-h-8 !px-3 !text-xs" onclick={() => onCorrect(entry)}>
					Korrigieren
				</button>
				{#if isModerator}
					<a
						href="/admin?edit={entry.id}#suche"
						class="chip !min-h-8 !border-stone-300 !bg-stone-900 !px-3 !text-xs !text-white hover:!bg-stone-800"
					>
						Direkt bearbeiten ✎
					</a>
				{/if}
			</div>

			<button
				type="button"
				class="chip !min-h-8 !px-2.5 !text-xs text-stone-500 hover:text-rose-700"
				disabled={flagged}
				onclick={() => onFlag(entry.id)}
			>
				{flagged ? 'Gemeldet' : '⚑ Melden'}
			</button>
		</div>

		<p class="text-[11px] text-stone-500">
			{#if entry.sourceUrl.startsWith('https://')}
				<a class="underline hover:text-basel-ink" href={entry.sourceUrl} target="_blank" rel="noreferrer">
					{entry.sourceName}
				</a>
			{:else}
				{entry.sourceName}
			{/if}
			· {entry.sourceLicense} · +{entry.upvotes} / −{entry.downvotes}
		</p>
	</div>
</details>
