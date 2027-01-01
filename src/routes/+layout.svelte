<script lang="ts">
	import '../app.css';
	import { onMount, type Snippet } from 'svelte';
	import { page } from '$app/state';
	import { pwa } from '$lib/browser/pwa.svelte';
	import PwaInstallModal from '$lib/components/PwaInstallModal.svelte';

	let { children }: { children: Snippet } = $props();

	const isHome = $derived(page.url.pathname === '/');
	const isDictionaryHash = $derived(isHome && page.url.hash === '#woerterbuch');
	const isTrain = $derived(page.url.pathname.startsWith('/trainieren'));
	const isAdmin = $derived(page.url.pathname.startsWith('/admin'));

	onMount(() => {
		pwa.init();
	});

	function openContributeFromNav() {
		if (page.url.pathname !== '/') {
			window.location.href = '/?contribute=1';
			return;
		}
		window.dispatchEvent(new CustomEvent('bebbisch:open-contribute'));
	}
</script>

<div class="flex min-h-dvh flex-col bg-paper text-basel-ink">
	<!-- Compact, overflow-proof Sticky Header -->
	<a href="#inhalt" class="sr-only focus:not-sr-only focus:p-3">Zum Inhalt springen</a>
	<header class="sticky top-0 z-30 border-b border-hairline/80 bg-paper/90 backdrop-blur-md">
		<div class="mx-auto flex h-14 max-w-5xl items-center justify-between gap-2 px-4 sm:h-16 sm:px-6">
			<!-- Brand -->
			<a href="/" class="group flex min-w-0 items-center gap-2.5">
				<span
					class="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-basel-ink text-base font-extrabold text-white shadow-2xs transition group-hover:scale-[1.03]"
				>
					B
					<span class="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-basel-red ring-2 ring-paper"></span>
				</span>
				<span class="truncate text-base font-bold tracking-tight text-basel-ink">
					Bebbisch<span class="font-normal text-stone-500">.ch</span>
				</span>
			</a>

			<!-- Desktop Nav + Actions -->
			<nav class="flex shrink-0 items-center gap-1 sm:gap-1.5" aria-label="Hauptnavigation">
				{#if !pwa.isOnline}
					<span
						class="inline-flex items-center gap-1.5 rounded-full bg-amber-100/90 px-2.5 py-1 text-xs font-semibold text-amber-900"
						title="Offline-Modus aktiv"
					>
						<span class="h-1.5 w-1.5 rounded-full bg-amber-600"></span>
						Offline
					</span>
				{/if}

				<a
					href="/#uebersetzer"
					class="hidden min-h-9 items-center rounded-xl px-3 text-sm transition md:inline-flex {isHome &&
					!isDictionaryHash
						? 'bg-surface-subtle font-semibold text-basel-ink'
						: 'font-medium text-stone-600 hover:bg-surface-subtle hover:text-basel-ink'}"
				>
					Übersetzen
				</a>
				<a
					href="/#woerterbuch"
					class="hidden min-h-9 items-center rounded-xl px-3 text-sm transition md:inline-flex {isDictionaryHash
						? 'bg-surface-subtle font-semibold text-basel-ink'
						: 'font-medium text-stone-600 hover:bg-surface-subtle hover:text-basel-ink'}"
				>
					Wörterbuch
				</a>
				<a
					href="/trainieren"
					class="hidden min-h-9 items-center gap-1.5 rounded-xl px-3 text-sm transition md:inline-flex {isTrain
						? 'bg-amber-50 font-semibold text-amber-950'
						: 'font-medium text-stone-600 hover:bg-surface-subtle hover:text-basel-ink'}"
				>
					<span>Trainieren</span>
				</a>
				{#if isAdmin}
					<a
						href="/admin"
						class="hidden min-h-9 items-center rounded-xl bg-surface-subtle px-3 text-sm font-semibold text-basel-ink md:inline-flex"
					>
						Moderation
					</a>
				{/if}

				{#if pwa.showInstallAction}
					<button
						type="button"
						onclick={() => pwa.triggerInstall()}
						class="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-hairline bg-white px-3 text-xs font-semibold text-basel-ink shadow-2xs transition hover:bg-surface-subtle cursor-pointer"
						title="Als App installieren"
					>
						<svg
							class="h-3.5 w-3.5 text-basel-red"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2.2"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								d="M12 3v12m0 0l-4-4m4 4l4-4M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2"
							/>
						</svg>
						<span>App</span>
					</button>
				{/if}

				<a
					href="https://github.com/bebbisch/bebbisch"
					target="_blank"
					rel="noreferrer"
					aria-label="GitHub Repository"
					title="Open Source auf GitHub"
					class="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-hairline bg-white text-stone-700 shadow-2xs transition hover:bg-surface-subtle hover:text-basel-ink sm:w-auto sm:gap-1.5 sm:px-3"
				>
					<svg class="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
						<path
							d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
						/>
					</svg>
					<span class="hidden text-xs font-semibold sm:inline">GitHub</span>
				</a>
			</nav>
		</div>
	</header>

	<main id="inhalt" class="flex-1">
		{@render children()}
	</main>

	<!-- Minimal Footer (with bottom spacing for mobile tab bar) -->
	<footer class="border-t border-hairline bg-white pb-24 md:pb-0">
		<div
			class="mx-auto flex max-w-5xl flex-col gap-2.5 px-4 py-5 text-xs text-stone-600 sm:flex-row sm:items-center sm:justify-between sm:px-6"
		>
			<div>
				<strong class="font-semibold text-basel-ink">Bebbisch.ch</strong> · Open Source (MIT · CC BY-SA 4.0)
			</div>
			<div class="flex flex-wrap items-center gap-x-4 gap-y-1.5">
				<a href="/trainieren" class="transition hover:text-basel-ink">Trainieren</a>
				<a data-sveltekit-reload href="/api/export?format=jsonl" class="transition hover:text-basel-ink">
					Open Data
				</a>
				<a href="/datenschutz" class="transition hover:text-basel-ink">Datenschutz</a>
				<a href="/admin" class="transition hover:text-basel-ink">Moderation</a>
				<a data-sveltekit-reload href="/api/health" class="transition hover:text-basel-ink">Status</a>
			</div>
		</div>
	</footer>

	<!-- Mobile Native-Style Bottom Navigation Bar -->
	<nav
		aria-label="Mobile Navigation"
		class="fixed inset-x-0 bottom-0 z-30 border-t border-hairline bg-white/95 backdrop-blur-md pb-safe md:hidden"
	>
		<div class="mx-auto grid max-w-md grid-cols-4 gap-1 px-2 pt-1.5">
			<a
				href="/#uebersetzer"
				class="flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold transition {isHome &&
				!isDictionaryHash
					? 'bg-surface-subtle/90 text-basel-ink'
					: 'text-stone-600 hover:text-basel-ink'}"
			>
				<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9">
					<path
						stroke-linecap="round"
						stroke-linejoin="round"
						d="M4 7h11M9 4v3m-3 7c1.2 1.8 3 3.2 5 4m-1-7c-.8 2.6-2.5 5-5 6.8M13 19l4-10 4 10m-1.2-3h-5.6"
					/>
				</svg>
				<span>Übersetzen</span>
			</a>
			<a
				href="/#woerterbuch"
				class="flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold transition {isDictionaryHash
					? 'bg-surface-subtle/90 text-basel-ink'
					: 'text-stone-600 hover:text-basel-ink'}"
			>
				<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9">
					<path
						stroke-linecap="round"
						stroke-linejoin="round"
						d="M4 6a2 2 0 012-2h12a2 2 0 012 2v13a1 1 0 01-1 1H6a2 2 0 01-2-2V6zm0 0v12m4-9h8m-8 4h5"
					/>
				</svg>
				<span>Wörterbuch</span>
			</a>
			<a
				href="/trainieren"
				class="flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold transition {isTrain
					? 'bg-amber-50/95 text-amber-950'
					: 'text-stone-600 hover:text-basel-ink'}"
			>
				<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9">
					<path
						stroke-linecap="round"
						stroke-linejoin="round"
						d="M4 7a2 2 0 012-2h9a2 2 0 012 2v8a2 2 0 01-2 2H6a2 2 0 01-2-2V7z"
					/>
					<path
						stroke-linecap="round"
						stroke-linejoin="round"
						d="M8 17v1a2 2 0 002 2h8a2 2 0 002-2v-7a2 2 0 00-2-2h-1"
					/>
				</svg>
				<span>Trainieren</span>
			</a>
			<button
				type="button"
				onclick={openContributeFromNav}
				class="flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold text-basel-red transition hover:bg-basel-red-soft/70 cursor-pointer"
			>
				<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1">
					<path stroke-linecap="round" stroke-linejoin="round" d="M12 5v14m-7-7h14" />
				</svg>
				<span>Beitragen</span>
			</button>
		</div>
	</nav>

	<PwaInstallModal />
</div>
