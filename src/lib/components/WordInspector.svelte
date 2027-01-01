<script lang="ts">
	import { reviewLabel, reviewOf } from '$lib/shared/lexicon';
	import { getUniqueVariants, type GlossaryLikeEntry } from '$lib/shared/offlineTranslator';

	let {
		entry,
		isModerator = false,
		onClose,
		onAddVariant,
		onCorrect,
		onUseWord
	}: {
		entry: GlossaryLikeEntry;
		isModerator?: boolean;
		onClose: () => void;
		onAddVariant: (entry: GlossaryLikeEntry) => void;
		onCorrect: (entry: GlossaryLikeEntry) => void;
		onUseWord: (word: string) => void;
	} = $props();

	const modVariants = $derived(getUniqueVariants(entry.bsModern, entry.variantsModern));
	const tradVariants = $derived(getUniqueVariants(entry.bsTraditional, entry.variantsTraditional));
</script>

<div
	class="animate-fade-up mt-3 rounded-2xl border border-hairline bg-white p-4 shadow-sm"
	role="region"
	aria-label="Wortdetails zu {entry.de}"
>
	<div class="flex items-start justify-between gap-2">
		<div class="flex items-center gap-2">
			<span class="text-sm font-bold text-basel-ink">{entry.de}</span>
			{#if entry.entryType === 'idiom'}
				<span class="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800"> Ausdruck </span>
			{/if}
		</div>
		<button
			type="button"
			onclick={onClose}
			aria-label="Wortdetails schliessen"
			class="inline-flex h-9 w-9 items-center justify-center rounded-full text-stone-600 hover:bg-surface-subtle hover:text-basel-ink cursor-pointer"
		>
			×
		</button>
	</div>

	<div class="mt-3 grid gap-3 sm:grid-cols-2">
		<div class="rounded-xl bg-paper px-3 py-2.5">
			<div class="text-xs font-semibold uppercase tracking-wider text-stone-600">Modern</div>
			<div class="mt-0.5 text-sm font-semibold text-basel-ink">
				{entry.bsModern || 'Fehlt noch'}{#if entry.bsModern}<span class="block text-xs text-stone-600">
						{reviewLabel[reviewOf(entry, 'modern', entry.bsModern)]}
					</span>{/if}
			</div>
			{#if modVariants.length > 0}
				<div class="mt-1.5 flex flex-wrap gap-1">
					{#each modVariants as v}
						<span class="rounded-full bg-white border border-hairline px-2 py-0.5 text-xs text-stone-600">
							{v}
						</span>
					{/each}
				</div>
			{/if}
		</div>

		<div class="rounded-xl bg-basel-red-soft/60 px-3 py-2.5">
			<div class="text-xs font-semibold uppercase tracking-wider text-basel-red">Traditionell</div>
			<div class="mt-0.5 text-sm font-semibold text-basel-ink">
				{entry.bsTraditional || 'Fehlt noch'}{#if entry.bsTraditional}<span
						class="block text-xs text-stone-600"
					>
						{reviewLabel[reviewOf(entry, 'traditional', entry.bsTraditional)]}
					</span>{/if}
			</div>
			{#if tradVariants.length > 0}
				<div class="mt-1.5 flex flex-wrap gap-1">
					{#each tradVariants as v}
						<span class="rounded-full bg-white border border-rose-200/80 px-2 py-0.5 text-xs text-stone-700">
							{v}
						</span>
					{/each}
				</div>
			{/if}
		</div>
	</div>

	{#if entry.notes}
		<p class="mt-2.5 text-xs leading-relaxed text-stone-600">{entry.notes}</p>
	{/if}

	<div class="mt-3 flex flex-wrap items-center gap-2 border-t border-hairline/70 pt-2.5">
		<button
			type="button"
			onclick={() => onAddVariant(entry)}
			class="inline-flex min-h-9 items-center gap-1 rounded-lg bg-surface-subtle px-3 text-xs font-semibold text-basel-ink hover:bg-stone-200/70 transition cursor-pointer"
		>
			+ Variante
		</button>
		<button
			type="button"
			onclick={() => onCorrect(entry)}
			class="inline-flex min-h-9 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-stone-600 hover:bg-surface-subtle hover:text-basel-ink transition cursor-pointer"
		>
			Korrigieren
		</button>
		{#if isModerator}
			<a
				href="/admin?edit={entry.id}#suche"
				class="inline-flex min-h-9 items-center gap-1 rounded-lg bg-stone-900 px-3 text-xs font-semibold text-white hover:bg-stone-800 transition"
			>
				Direkt bearbeiten ✎
			</a>
		{/if}
		<button
			type="button"
			onclick={() => onUseWord(entry.de)}
			class="ml-auto inline-flex min-h-9 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-stone-600 hover:bg-surface-subtle hover:text-basel-ink transition cursor-pointer"
		>
			Übersetzen ↗
		</button>
	</div>
</div>
