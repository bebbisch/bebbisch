<script lang="ts">
	import '../app.css';
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();
</script>

<div class="min-h-screen flex flex-col">
	<header class="sticky top-0 z-30 border-b border-stone-200/80 bg-white/90 backdrop-blur-md">
		<div class="mx-auto flex max-w-5xl items-center justify-between px-4 py-3 sm:px-6">
			<a href="/" class="flex items-center gap-2.5 group">
				<span
					class="flex h-9 w-9 items-center justify-center rounded-xl bg-stone-900 text-lg font-extrabold text-white shadow-xs transition group-hover:scale-105 relative"
				>
					B
					<span class="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-basel-red ring-2 ring-white"></span>
				</span>
				<div class="leading-tight">
					<span class="block text-base font-bold tracking-tight text-stone-900">Bebbisch.ch</span>
					<span class="block text-xs text-stone-500">Baslerdütsch &amp; Baseldytsch</span>
				</div>
			</a>

			<nav class="flex items-center gap-1 sm:gap-2 text-sm font-medium text-stone-600">
				<a href="#uebersetzer" class="rounded-lg px-2.5 py-1.5 hover:bg-stone-100 hover:text-stone-900 transition">
					Übersetzer
				</a>
				<a href="#glossar" class="rounded-lg px-2.5 py-1.5 hover:bg-stone-100 hover:text-stone-900 transition">
					Glossar
				</a>
				<a
					href="/api/export?format=jsonl"
					class="hidden sm:inline-flex rounded-lg px-2.5 py-1.5 hover:bg-stone-100 hover:text-stone-900 transition"
					title="Offenen Datensatz herunterladen (CC BY-SA 4.0)"
				>
					Open Data
				</a>
				<a
					href="https://github.com/bebbisch/bebbisch"
					target="_blank"
					rel="noreferrer"
					class="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-stone-800 shadow-2xs hover:bg-stone-50 transition"
				>
					<span>GitHub</span>
				</a>
			</nav>
		</div>
	</header>

	<main class="flex-1">
		{@render children()}
	</main>

	<footer class="border-t border-stone-200 bg-white">
		<div class="mx-auto flex max-w-5xl flex-col gap-3 px-4 py-6 text-xs text-stone-500 sm:flex-row sm:items-center sm:justify-between sm:px-6">
			<div>
				<strong class="font-semibold text-stone-700">Bebbisch.ch</strong> — Open Source, von allen für alle.
				Code: MIT · Sprachdaten: CC BY-SA 4.0.
			</div>
			<div class="flex flex-wrap items-center gap-3">
				<a href="/datenschutz" class="underline decoration-stone-300 hover:text-stone-800">
					Datenschutz
				</a>
				<a href="/admin" class="underline decoration-stone-300 hover:text-stone-800">
					Moderation
				</a>
				<a href="/api/export?format=jsonl" class="underline decoration-stone-300 hover:text-stone-800">
					JSONL-Export
				</a>
				<a href="/api/export?format=json" class="underline decoration-stone-300 hover:text-stone-800">
					JSON-Export
				</a>
				<a href="/api/health" class="underline decoration-stone-300 hover:text-stone-800">
					Status
				</a>
				<a
					href="https://github.com/bebbisch/bebbisch"
					target="_blank"
					rel="noreferrer"
					class="underline decoration-stone-300 hover:text-stone-800"
				>
					Mitmachen
				</a>
			</div>
		</div>
	</footer>
</div>
