/// <reference types="@sveltejs/kit" />
/// <reference no-default-lib="true"/>
/// <reference lib="esnext" />
/// <reference lib="webworker" />

import { build, files, version } from '$service-worker';

const sw = self as unknown as ServiceWorkerGlobalScope;

const STATIC_CACHE = `bebbisch-static-${version}`;
const RUNTIME_CACHE = `bebbisch-runtime-${version}`;

const PRECACHE_ASSETS = [...build, ...files].filter(
	(asset) => !asset.endsWith('.wasm') && !asset.includes('/workers/')
);
const PRECACHE_SET = new Set(PRECACHE_ASSETS);

sw.addEventListener('install', (event) => {
	event.waitUntil(
		caches
			.open(STATIC_CACHE)
			.then((cache) => cache.addAll(PRECACHE_ASSETS))
			.then(() => sw.skipWaiting())
	);
});

sw.addEventListener('activate', (event) => {
	event.waitUntil(
		(async () => {
			const keys = await caches.keys();
			await Promise.all(
				keys
					.filter((key) => key !== STATIC_CACHE && key !== RUNTIME_CACHE)
					.map((key) => caches.delete(key))
			);
			await sw.clients.claim();
		})()
	);
});

sw.addEventListener('message', (event) => {
	if (event.data?.type === 'SKIP_WAITING') {
		void sw.skipWaiting();
	}
});

sw.addEventListener('fetch', (event) => {
	const { request } = event;
	if (request.method !== 'GET') return;

	const url = new URL(request.url);
	if (url.origin !== sw.location.origin) return;

	// Never cache moderation or auth endpoints
	if (url.pathname.startsWith('/admin') || url.pathname.startsWith('/auth')) {
		return;
	}

	// 1. Pre-cached static & build assets: Cache-First
	if (PRECACHE_SET.has(url.pathname)) {
		event.respondWith(
			caches.match(request).then((cached) => cached ?? fetch(request))
		);
		return;
	}

	// 2. Public glossary API: Stale-While-Revalidate for fast offline dictionary
	if (url.pathname === '/api/entries') {
		event.respondWith(
			(async () => {
				const cache = await caches.open(RUNTIME_CACHE);
				const cached = await cache.match(request);
				const networkPromise = fetch(request)
					.then((response) => {
						if (response.ok) {
							void cache.put(request, response.clone());
						}
						return response;
					})
					.catch(() => null);

				if (cached) {
					event.waitUntil(networkPromise);
					return cached;
				}

				const networkRes = await networkPromise;
				if (networkRes) return networkRes;

				return new Response(
					JSON.stringify({ entries: [], offline: true }),
					{ headers: { 'Content-Type': 'application/json' }, status: 200 }
				);
			})()
		);
		return;
	}

	// 3. Page navigations & SvelteKit data requests: Network-First with Cache Fallback
	if (request.mode === 'navigate' || url.pathname.endsWith('__data.json')) {
		event.respondWith(
			(async () => {
				const cache = await caches.open(RUNTIME_CACHE);
				try {
					const response = await fetch(request);
					if (response.ok) {
						void cache.put(request, response.clone());
					}
					return response;
				} catch {
					const cached = (await cache.match(request)) ?? (await cache.match('/'));
					if (cached) return cached;
					return new Response('Offline – bitte Verbindung prüfen.', {
						status: 503,
						headers: { 'Content-Type': 'text/plain; charset=utf-8' }
					});
				}
			})()
		);
	}
});
