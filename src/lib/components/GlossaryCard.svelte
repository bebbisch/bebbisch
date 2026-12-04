<script lang="ts">
	import {
		getUniqueVariants,
		type GlossaryLikeEntry
	} from '$lib/shared/offlineTranslator';

	let {
		entry,
		voted,
		flagged,
		onVote,
		onFlag,
		onTryTranslate,
		onAddVariant,
		onCorrect
	}: {
		entry: GlossaryLikeEntry;
		voted?: 'up' | 'down';
		flagged?: boolean;
		onVote: (id: number, vote: 'up' | 'down') => void;
		onFlag: (id: number) => void;
		onTryTranslate: (entry: GlossaryLikeEntry) => void;
		onAddVariant: (entry: GlossaryLikeEntry) => void;
		onCorrect: (entry: GlossaryLikeEntry) => void;
	} = $props();

	let copiedChip = $state('');

	const modVariants = $derived(getUniqueVariants(entry.bsModern, entry.variantsModern));
	const tradVariants = $derived(getUniqueVariants(entry.bsTraditional, entry.variantsTraditional));

	async function copyVariant(value: string) {
		try {
			await navigator.clipboard.writeText(value);
			copiedChip = value;
			setTimeout(() => {
				if (copiedChip === value) copiedChip = '';
			}, 1200);
		} catch {
			// Ignore clipboard permission errors
		}
	}
</script>

<article
	class="group rounded-2xl border border-hairline bg-white p-4 transition hover:border-stone-300/90 sm:p-5"
>
	<!-- Top row: Hochdeutsch + status + quick actions -->
	<div class="flex items-start justify-between gap-3">
		<div class="min-w-0 flex-1">
			<div class="flex flex-wrap items-center gap-1.5">
				<h3 class="text-base font-semibold tracking-tight text-basel-ink">{entry.de}</h3>
				{#if entry.entryType === 'word'}
					<span class="rounded-full bg-surface-subtle px-2 py-0.5 text-[11px] font-medium text-stone-500">
						Wort
					</span>
				{:else if entry.entryType === 'idiom'}
					<span class="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
						Ausdruck
					</span>
				{/if}
				{#if entry.status === 'verified'}
					<span
						class="inline-flex h-5 w-5 items-center justify-center rounded-full bg-emerald-50 text-[11px] font-bold text-emerald-700"
						title="Geprüft"
						aria-label="Geprüfter Eintrag"
					>
						✓
					</span>
				{:else}
					<span class="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
						Offen
					</span>
				{/if}
			</div>
		</div>

		<button
			type="button"
			onclick={() => onTryTranslate(entry)}
			title="Im Übersetzer öffnen"
			aria-label="Im Übersetzer öffnen"
			class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-stone-400 transition hover:bg-surface-subtle hover:text-basel-ink cursor-pointer"
		>
			<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
				<path stroke-linecap="round" stroke-linejoin="round" d="M7 17L17 7M17 7H8M17 7v9" />
			</svg>
		</button>
	</div>

	<!-- Modern vs Traditionell + Variants -->
	<div class="mt-3 grid gap-3 sm:grid-cols-2">
		<!-- Modern -->
		<div class="rounded-xl bg-paper/90 px-3.5 py-2.5">
			<div class="text-[11px] font-semibold uppercase tracking-wider text-stone-400">Modern</div>
			<button
				type="button"
				onclick={() => copyVariant(entry.bsModern)}
				title="Zum Kopieren antippen"
				class="mt-0.5 inline-flex max-w-full items-center gap-1.5 text-left text-[15px] font-semibold text-basel-ink transition hover:text-stone-700 cursor-pointer"
			>
				<span>{entry.bsModern}</span>
				{#if copiedChip === entry.bsModern}
					<span class="text-xs font-medium text-emerald-600">✓</span>
				{/if}
			</button>
			{#if modVariants.length > 0}
				<div class="mt-2 flex flex-wrap items-center gap-1.5">
					<span class="text-[11px] text-stone-400">auch:</span>
					{#each modVariants as variant}
						<button
							type="button"
							onclick={() => copyVariant(variant)}
							title="Zum Kopieren antippen"
							class="inline-flex min-h-7 items-center gap-1 rounded-full border border-hairline bg-white px-2.5 py-0.5 text-xs text-stone-700 transition hover:border-stone-400 hover:text-basel-ink cursor-pointer"
						>
							<span>{variant}</span>
							{#if copiedChip === variant}
								<span class="text-emerald-600">✓</span>
							{/if}
						</button>
					{/each}
				</div>
			{/if}
		</div>

		<!-- Traditionell -->
		<div class="rounded-xl bg-basel-red-soft/55 px-3.5 py-2.5">
			<div class="text-[11px] font-semibold uppercase tracking-wider text-basel-red/80">
				Traditionell
			</div>
			<button
				type="button"
				onclick={() => copyVariant(entry.bsTraditional)}
				title="Zum Kopieren antippen"
				class="mt-0.5 inline-flex max-w-full items-center gap-1.5 text-left text-[15px] font-semibold text-basel-ink transition hover:text-basel-red cursor-pointer"
			>
				<span>{entry.bsTraditional}</span>
				{#if copiedChip === entry.bsTraditional}
					<span class="text-xs font-medium text-emerald-600">✓</span>
				{/if}
			</button>
			{#if tradVariants.length > 0}
				<div class="mt-2 flex flex-wrap items-center gap-1.5">
					<span class="text-[11px] text-basel-red/60">auch:</span>
					{#each tradVariants as variant}
						<button
							type="button"
							onclick={() => copyVariant(variant)}
							title="Zum Kopieren antippen"
							class="inline-flex min-h-7 items-center gap-1 rounded-full border border-rose-200/80 bg-white px-2.5 py-0.5 text-xs text-stone-700 transition hover:border-basel-red/50 hover:text-basel-ink cursor-pointer"
						>
							<span>{variant}</span>
							{#if copiedChip === variant}
								<span class="text-emerald-600">✓</span>
							{/if}
						</button>
					{/each}
				</div>
			{/if}
		</div>
	</div>

	<!-- Concise Note / Attribution -->
	{#if entry.notes || entry.sourceUrl}
		<div class="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs leading-relaxed text-stone-500">
			{#if entry.notes}
				<span>{entry.notes}</span>
			{/if}
			{#if entry.sourceUrl}
				<a
					href={entry.sourceUrl}
					target="_blank"
					rel="noopener noreferrer"
					class="inline-flex items-center gap-0.5 font-medium text-stone-600 underline decoration-stone-300 hover:text-basel-ink"
				>
					{entry.sourceName} ↗
				</a>
			{/if}
		</div>
	{/if}

	<!-- Footer Action Bar (≥40px touch targets) -->
	<div class="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-hairline/70 pt-2.5">
		<div class="flex items-center gap-1">
			<button
				type="button"
				onclick={() => onAddVariant(entry)}
				class="inline-flex min-h-10 items-center gap-1 rounded-xl px-3 text-xs font-semibold text-stone-600 transition hover:bg-surface-subtle hover:text-basel-ink cursor-pointer"
			>
				+ Variante
			</button>
			<button
				type="button"
				onclick={() => onCorrect(entry)}
				class="inline-flex min-h-10 items-center gap-1 rounded-xl px-2.5 text-xs font-medium text-stone-500 transition hover:bg-surface-subtle hover:text-basel-ink cursor-pointer"
			>
				Korrigieren
			</button>
		</div>

		<div class="flex items-center gap-1">
			<button
				type="button"
				disabled={Boolean(voted)}
				onclick={() => onVote(entry.id, 'up')}
				class="inline-flex min-h-10 min-w-11 items-center justify-center gap-1 rounded-xl border px-2.5 text-xs font-semibold tabular-nums transition cursor-pointer {voted ===
				'up'
					? 'border-emerald-300 bg-emerald-50 text-emerald-800'
					: 'border-hairline bg-white text-stone-700 hover:bg-paper disabled:opacity-50'}"
				title="Stimmt"
				aria-label="Zustimmen ({entry.upvotes})"
			>
				▲ {entry.upvotes}
			</button>
			<button
				type="button"
				disabled={Boolean(voted)}
				onclick={() => onVote(entry.id, 'down')}
				class="inline-flex min-h-10 min-w-11 items-center justify-center gap-1 rounded-xl border px-2.5 text-xs font-semibold tabular-nums transition cursor-pointer {voted ===
				'down'
					? 'border-rose-300 bg-rose-50 text-rose-800'
					: 'border-hairline bg-white text-stone-500 hover:bg-paper disabled:opacity-50'}"
				title="Unpassend"
				aria-label="Ablehnen ({entry.downvotes})"
			>
				▼ {entry.downvotes}
			</button>
			<button
				type="button"
				disabled={Boolean(flagged)}
				onclick={() => onFlag(entry.id)}
				class="inline-flex h-10 w-10 items-center justify-center rounded-xl text-stone-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40 cursor-pointer"
				title="Melden"
				aria-label="Eintrag melden"
			>
				⚑
			</button>
		</div>
	</div>
</article>
