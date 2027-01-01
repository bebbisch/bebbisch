<script lang="ts">
	import { pwa } from '$lib/browser/pwa.svelte';
</script>

<svelte:window
	onkeydown={(e) => {
		if (e.key === 'Escape' && pwa.showIosGuide) {
			pwa.showIosGuide = false;
		}
	}}
/>

<!-- iOS Safari Install Guide Sheet -->
{#if pwa.showIosGuide}
	<div
		class="fixed inset-0 z-50 flex items-end justify-center bg-basel-ink/40 p-4 backdrop-blur-[2px] sm:items-center"
		role="dialog"
		aria-modal="true"
		aria-labelledby="ios-install-title"
	>
		<button
			type="button"
			onclick={() => (pwa.showIosGuide = false)}
			aria-label="Schliessen"
			class="absolute inset-0 h-full w-full cursor-default"
		></button>

		<div class="animate-sheet-mobile relative z-10 w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl pb-safe">
			<div class="flex items-center justify-between">
				<h2 id="ios-install-title" class="text-base font-bold text-basel-ink">
					Als App installieren
				</h2>
				<button
					type="button"
					onclick={() => (pwa.showIosGuide = false)}
					aria-label="Schliessen"
					class="inline-flex h-9 w-9 items-center justify-center rounded-full text-stone-600 hover:bg-surface-subtle hover:text-basel-ink cursor-pointer"
				>
					×
				</button>
			</div>

			<ol class="mt-4 space-y-3 text-sm text-stone-700">
				<li class="flex items-center gap-3">
					<span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-surface-subtle text-xs font-bold text-basel-ink">
						1
					</span>
					<span>Unten auf <strong>Teilen</strong> tippen</span>
				</li>
				<li class="flex items-center gap-3">
					<span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-surface-subtle text-xs font-bold text-basel-ink">
						2
					</span>
					<span><strong>Zum Home-Bildschirm</strong> wählen</span>
				</li>
			</ol>

			<button
				type="button"
				onclick={() => (pwa.showIosGuide = false)}
				class="mt-5 w-full min-h-11 rounded-xl bg-basel-ink text-sm font-semibold text-white hover:bg-stone-800 transition cursor-pointer"
			>
				Verstanden
			</button>
		</div>
	</div>
{/if}

<!-- Non-intrusive PWA Update Toast -->
{#if pwa.updateAvailable}
	<div
		class="animate-fade-up fixed bottom-20 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-full bg-basel-ink px-4 py-2 text-xs font-medium text-white shadow-lg sm:bottom-5"
	>
		<span>Neue Version verfügbar</span>
		<button
			type="button"
			onclick={() => pwa.applyUpdate()}
			class="rounded-full bg-white px-3 py-1 text-xs font-semibold text-basel-ink hover:bg-stone-200 transition cursor-pointer"
		>
			Aktualisieren
		</button>
	</div>
{/if}
