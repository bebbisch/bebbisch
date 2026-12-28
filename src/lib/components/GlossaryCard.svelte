<script lang="ts">
	import type { GlossaryLikeEntry, DialectStyle } from '$lib/shared/offlineTranslator';
	import { reviewLabel, reviewOf, forms, primary } from '$lib/shared/lexicon';
	import { voteKey } from '$lib/browser/dictionary';
	type Entry = GlossaryLikeEntry;
	let {
		entry,
		votes,
		flagged,
		onVote,
		onFlag,
		onTryTranslate,
		onAddVariant,
		onCorrect
	}: {
		entry: Entry;
		votes: Record<string, 'up' | 'down'>;
		flagged?: boolean;
		onVote: (id: number, style: DialectStyle, value: string, vote: 'up' | 'down') => void;
		onFlag: (id: number) => void;
		onTryTranslate: (entry: Entry) => void;
		onAddVariant: (entry: Entry) => void;
		onCorrect: (entry: Entry) => void;
	} = $props();
	const styles = ['modern', 'traditional'] as const;
	let feedback = $state('');
	async function copy(value: string) {
		try {
			await navigator.clipboard.writeText(value);
			feedback = 'Kopiert';
		} catch {
			feedback = 'Bitte Text markieren und kopieren.';
		}
	}
</script>

<details class="rounded-2xl border border-hairline bg-white p-4 text-sm [overflow-wrap:anywhere]">
	<summary class="grid items-start gap-3 sm:grid-cols-3">
		<span class="font-bold">{entry.de} <span class="text-xs font-medium text-stone-600">Details ▾</span></span>
		{#each styles as style}
			{@const v = primary(entry, style)}
			<span>
				<span class="block text-xs text-stone-600">
					{style === 'modern' ? 'Modern' : 'Traditionell'}{v
						? ' · ' + reviewLabel[reviewOf(entry, style, v)]
						: ''}
				</span>
				<strong>{v || 'Fehlt noch'}</strong>
			</span>
		{/each}
	</summary>
	<div class="mt-4 space-y-3 border-t border-hairline pt-4">
		{#each styles as style}
			{#each [...new Set(forms(entry, style))] as value}
				{@const voted = votes[voteKey(entry.id, style, value)]}
				<div class="flex flex-wrap items-center gap-2">
					<span class="grow">
						{style === 'modern' ? 'Modern' : 'Traditionell'} · <strong>{value}</strong> · {reviewLabel[
							reviewOf(entry, style, value)
						]}
					</span>
					<button class="chip" onclick={() => copy(value)}>Kopieren</button>
					{#if voted}<span>Abgestimmt</span>{:else}
						<button class="chip" onclick={() => onVote(entry.id, style, value, 'up')}>Stimme zu</button>
						<button class="chip" onclick={() => onVote(entry.id, style, value, 'down')}>
							Stimme dagegen
						</button>{/if}
				</div>
			{/each}
		{/each}
		<p aria-live="polite">{feedback}</p>
		<p>{entry.notes}</p>
		{#if entry.grammarTags.includes('unclassified')}<p>
				Quellenform ohne gesonderte Zuordnung zu einem Schreibprofil.
			</p>{/if}
		<p class="text-xs text-stone-600">
			{#if entry.sourceUrl.startsWith('https://')}<a class="underline" href={entry.sourceUrl}>
					{entry.sourceName}
				</a>{:else}{entry.sourceName}{/if} · {entry.sourceLicense} · {entry.upvotes} dafür / {entry.downvotes} dagegen
			(alle Formen)
		</p>
		<div class="flex flex-wrap gap-2">
			<button class="chip" onclick={() => onTryTranslate(entry)}>Übersetzen ↗</button>
			<button class="chip" onclick={() => onAddVariant(entry)}>+ Variante</button>
			<button class="chip" onclick={() => onCorrect(entry)}>Korrigieren</button>
			<button class="chip ml-auto" disabled={flagged} onclick={() => onFlag(entry.id)}>
				{flagged ? 'Gemeldet' : 'Melden'}
			</button>
		</div>
	</div>
</details>
