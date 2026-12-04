<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import type { PageData } from './$types';
	import { LocalBrowserTranslator, type LocalEngineState } from '$lib/browser/localEngine';
	import { pwa } from '$lib/browser/pwa.svelte';
	import {
		getUniqueVariants,
		rankEntriesForQuery,
		translateOffline,
		type DialectStyle,
		type GlossaryLikeEntry,
		type TranslationDirection
	} from '$lib/shared/offlineTranslator';
	import { checkBsToDeOutput, checkDialectOutput } from '$lib/shared/dialectCheck';
	import { analyzeBaselLinguistics, convertBaselStyle } from '$lib/shared/baselLinguistics';
	import {
		computeLiveTranslatePlan,
		detectDirectionHint,
		type DirectionHint
	} from '$lib/shared/liveTranslate';
	import ContributeSheet, { type SheetContext } from '$lib/components/ContributeSheet.svelte';
	import GlossaryCard from '$lib/components/GlossaryCard.svelte';
	import WordInspector from '$lib/components/WordInspector.svelte';

	let { data }: { data: PageData } = $props();

	type Engine = 'server' | 'browser';
	type Entry = PageData['entries'][number];

	interface TranslationView {
		translation: string;
		otherStyleTranslation?: string;
		variants?: {
			modern: string[];
			traditional: string[];
		};
		grammarNotes: string;
		source: string;
		qualityStatus?: 'verified' | 'unverified' | 'uncertain';
		qualityWarnings?: string[];
		retried?: boolean;
		modelName?: string;
		matchedEntryId?: number;
		directionHint?: DirectionHint;
		matchedGlossary?: Entry[];
	}

	const RECENT_STORAGE_KEY = 'bebbisch:recent:v1';
	const CACHE_STORAGE_KEY = 'bebbisch:glossary-cache:v1';

	// Translator state — EMPTY by default for instant direct typing!
	let direction = $state<Direction>('de-to-bs');
	type Direction = TranslationDirection;
	let style = $state<DialectStyle>('modern');
	let engine = $state<Engine>('server');
	let inputText = $state('');
	let translating = $state(false);
	let errorMessage = $state('');
	let result = $state<TranslationView | null>(null);
	let selectedVariant = $state<string | null>(null);
	let inspectedWord = $state<GlossaryLikeEntry | null>(null);
	let copied = $state(false);
	let confirming = $state(false);
	let confirmedKeys = $state<Record<string, boolean>>({});
	let showBetaInfo = $state(false);

	// Voice input (Web Speech API)
	let supportsSpeech = $state(false);
	let listening = $state(false);
	let speechRecognition: { start: () => void; stop: () => void } | null = null;

	// Input DOM ref for desktop autofocus & clear refocus
	let inputEl: HTMLTextAreaElement | null = null;

	// Debounce & abort controllers
	let translateTimer: ReturnType<typeof setTimeout> | null = null;
	let translateAbort: AbortController | null = null;
	let lastTranslatedKey = '';
	let searchTimer: ReturnType<typeof setTimeout> | null = null;
	let searchAbort: AbortController | null = null;

	// Recent translations (local, works offline)
	let recentInputs = $state<string[]>([]);

	// Browser WebGPU/WASM worker state
	let localEngine: LocalBrowserTranslator | null = null;
	let localState = $state<LocalEngineState>('idle');
	let localDevice = $state<'webgpu' | 'wasm' | undefined>(undefined);
	let localProgress = $state<number | undefined>(undefined);
	let localStatusMessage = $state('');
	let hasWebGpu = $state(false);

	// Dictionary / Glossary state
	let entriesOverride = $state<Entry[] | null>(null);
	let countsOverride = $state<PageData['counts'] | null>(null);
	let hasMoreOverride = $state<boolean | null>(null);
	const entries = $derived(entriesOverride ?? data.entries);
	const counts = $derived(countsOverride ?? data.counts);
	const hasMore = $derived(hasMoreOverride ?? data.hasMore);
	let cachedAllEntries = $state<Entry[]>([]);
	let searchQuery = $state('');
	let activeTypeFilter = $state<'all' | 'phrase' | 'lexicon'>('all');
	let loadingEntries = $state(false);
	let loadingMore = $state(false);
	let votedIds = $state<Record<number, 'up' | 'down'>>({});
	let flaggedIds = $state<Record<number, boolean>>({});

	// Contribute Slide-Over / Bottom-Sheet state
	let sheetOpen = $state(false);
	let sheetContext = $state<SheetContext>({ mode: 'entry' });

	// Global toast feedback
	let toastMessage = $state('');
	let toastTimer: ReturnType<typeof setTimeout> | null = null;

	const quickExamples = [
		'Guten Morgen, wie geht es dir?',
		'Regenschirm',
		'Taschentuch',
		'Das Kind geht heute nicht in die Schule.',
		'Fähre',
		'Butter'
	];

	// Active displayed translation (primary or user-swapped variant)
	const displayedTranslation = $derived(selectedVariant ?? result?.translation ?? '');

	const currentConfirmKey = $derived(
		result ? `${direction}|${style}|${inputText.trim()}|${displayedTranslation.trim()}` : ''
	);
	const isCurrentConfirmed = $derived(
		Boolean(currentConfirmKey && confirmedKeys[currentConfirmKey]) ||
			Boolean(result?.matchedEntryId && votedIds[result.matchedEntryId] === 'up')
	);

	// Clickable variant pills (deduplicated, allowing smooth swap back to primary too!)
	const activeVariants = $derived.by(() => {
		if (!result || direction === 'bs-to-de') return [];
		const rawList =
			style === 'traditional'
				? result.variants?.traditional ?? []
				: result.variants?.modern ?? [];
		const all = getUniqueVariants(result.translation, rawList);
		if (selectedVariant) {
			return [result.translation, ...all.filter((v) => v !== selectedVariant)];
		}
		return all;
	});

	function showToast(msg: string) {
		toastMessage = msg;
		if (toastTimer) clearTimeout(toastTimer);
		toastTimer = setTimeout(() => {
			toastMessage = '';
		}, 3800);
	}

	function saveRecent(text: string) {
		const clean = text.trim();
		if (!clean || clean.length > 80) return;
		const next = [clean, ...recentInputs.filter((r) => r.toLowerCase() !== clean.toLowerCase())].slice(0, 5);
		recentInputs = next;
		try {
			localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
		} catch {
			// Ignore storage quota errors
		}
	}

	onMount(() => {
		hasWebGpu = typeof navigator !== 'undefined' && 'gpu' in navigator;

		// Load local recent history & cached dictionary for offline support
		try {
			const savedRecent = localStorage.getItem(RECENT_STORAGE_KEY);
			if (savedRecent) {
				const parsed = JSON.parse(savedRecent);
				if (Array.isArray(parsed)) recentInputs = parsed.slice(0, 5);
			}
			const savedCache = localStorage.getItem(CACHE_STORAGE_KEY);
			if (savedCache) {
				const parsed = JSON.parse(savedCache);
				if (Array.isArray(parsed) && parsed.length > 0) cachedAllEntries = parsed;
			}
		} catch {
			// Ignore malformed storage
		}

		// Background warm-cache of glossary entries for instant offline search & translation
		if (navigator.onLine) {
			fetch('/api/entries?limit=100')
				.then((r) => (r.ok ? r.json() : null))
				.then((payload) => {
					if (payload?.entries?.length) {
						cachedAllEntries = payload.entries;
						try {
							localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(payload.entries));
						} catch {
							// Ignore quota errors
						}
					}
				})
				.catch(() => {});
		}

		// Web Speech API check (de-CH voice dictation)
		const win = window as unknown as {
			SpeechRecognition?: new () => {
				lang: string;
				interimResults: boolean;
				onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
				onend: (() => void) | null;
				onerror: (() => void) | null;
				start: () => void;
				stop: () => void;
			};
			webkitSpeechRecognition?: new () => {
				lang: string;
				interimResults: boolean;
				onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
				onend: (() => void) | null;
				onerror: (() => void) | null;
				start: () => void;
				stop: () => void;
			};
		};
		const SpeechCtor = win.SpeechRecognition ?? win.webkitSpeechRecognition;
		if (SpeechCtor) {
			supportsSpeech = true;
			const rec = new SpeechCtor();
			rec.lang = 'de-CH';
			rec.interimResults = false;
			rec.onresult = (event) => {
				const transcript = event.results?.[0]?.[0]?.transcript?.trim();
				if (transcript) {
					inputText = transcript;
					void runTranslate();
				}
			};
			rec.onend = () => {
				listening = false;
			};
			rec.onerror = () => {
				listening = false;
			};
			speechRecognition = rec;
		}

		localEngine = new LocalBrowserTranslator({
			modelId: data.browserModelId,
			arch: data.browserModelArch,
			onStatus: (info) => {
				localState = info.state;
				if (info.device) localDevice = info.device;
				if (info.percent !== undefined) localProgress = info.percent;
				if (info.message) localStatusMessage = info.message;
			}
		});

		// Focus input on desktop so user can type immediately without clicking
		if (window.innerWidth >= 768) {
			inputEl?.focus();
		}

		// Open contribute sheet if triggered from mobile bottom nav or query param
		const handleOpenContribute = () => openNewEntrySheet();
		window.addEventListener('bebbisch:open-contribute', handleOpenContribute);

		if (new URLSearchParams(window.location.search).get('contribute') === '1') {
			openNewEntrySheet();
		}

		return () => {
			window.removeEventListener('bebbisch:open-contribute', handleOpenContribute);
		};
	});

	onDestroy(() => {
		if (translateTimer) clearTimeout(translateTimer);
		if (searchTimer) clearTimeout(searchTimer);
		if (toastTimer) clearTimeout(toastTimer);
		translateAbort?.abort();
		searchAbort?.abort();
		localEngine?.destroy();
	});

	function getTranslateKey(trimmed: string): string {
		return `${engine}|${direction}|${style}|${trimmed}`;
	}

	function scheduleLiveTranslate(event?: Event) {
		if (translateTimer) clearTimeout(translateTimer);
		const trimmed = inputText.trim();
		if (!trimmed) {
			translateAbort?.abort();
			lastTranslatedKey = '';
			result = null;
			selectedVariant = null;
			inspectedWord = null;
			errorMessage = '';
			translating = false;
			return;
		}
		// In Local WebGPU/WASM mode, let user trigger explicitly if model isn't loaded yet
		if (engine === 'browser' && localState !== 'ready') return;

		const inputType =
			event && 'inputType' in event && typeof (event as InputEvent).inputType === 'string'
				? (event as InputEvent).inputType
				: undefined;
		const plan = computeLiveTranslatePlan({
			rawText: inputText,
			lastTranslatedKey,
			currentKey: getTranslateKey(trimmed),
			inputType
		});
		if (!plan.shouldTranslate) return;

		translateTimer = setTimeout(() => {
			void runTranslate();
		}, plan.delayMs);
	}

	function clearInput() {
		if (translateTimer) clearTimeout(translateTimer);
		translateAbort?.abort();
		lastTranslatedKey = '';
		inputText = '';
		result = null;
		selectedVariant = null;
		inspectedWord = null;
		errorMessage = '';
		translating = false;
		inputEl?.focus();
	}

	function toggleVoiceInput() {
		if (!speechRecognition) return;
		if (listening) {
			speechRecognition.stop();
			listening = false;
		} else {
			listening = true;
			speechRecognition.start();
		}
	}

	function swapDirection() {
		const nextText = displayedTranslation;
		direction = direction === 'de-to-bs' ? 'bs-to-de' : 'de-to-bs';
		selectedVariant = null;
		inspectedWord = null;
		if (nextText) {
			inputText = nextText;
			void runTranslate();
		} else {
			lastTranslatedKey = '';
			result = null;
		}
	}

	const activeDirectionHint = $derived.by(() => {
		if (!result || isVerifiedSource(result.source)) return null;
		if (result.directionHint) return result.directionHint;
		const pool = cachedAllEntries.length > 0 ? cachedAllEntries : entries;
		return detectDirectionHint(inputText, direction, style, pool);
	});

	function applyDirectionHint(nextDirection: Direction) {
		direction = nextDirection;
		selectedVariant = null;
		inspectedWord = null;
		lastTranslatedKey = '';
		if (inputText.trim()) {
			void runTranslate();
		}
	}

	function switchStyle(nextStyle: DialectStyle) {
		if (style === nextStyle) return;
		style = nextStyle;
		selectedVariant = null;
		if (inputText.trim()) {
			void runTranslate();
		}
	}

	async function runTranslate() {
		const trimmed = inputText.trim();
		if (!trimmed) return;
		const requestKey = getTranslateKey(trimmed);

		if (translateTimer) clearTimeout(translateTimer);
		translateAbort?.abort();
		const controller = new AbortController();
		translateAbort = controller;

		translating = true;
		errorMessage = '';
		selectedVariant = null;
		inspectedWord = null;

		try {
			if (engine === 'browser') {
				const pool = cachedAllEntries.length > 0 ? cachedAllEntries : entries;
				const ranked = rankEntriesForQuery(trimmed, pool, { maxGlossary: 10, maxPhrases: 5 });

				// 0 ms verified fast-path when an exact community/phonetic dictionary match exists
				if (ranked.exact) {
					result = translateOffline(trimmed, direction, style, pool);
					lastTranslatedKey = requestKey;
					saveRecent(trimmed);
					return;
				}

				if (!localEngine) throw new Error('Lokale Engine nicht bereit.');
				const matchedWords = ranked.matchedGlossary.slice(0, 10).map((e) => ({
					de: e.de,
					bsModern: e.bsModern,
					bsTraditional: e.bsTraditional
				}));
				const phraseExamples = ranked.relatedPhrases.slice(0, 4).map((e) => ({
					de: e.de,
					bsModern: e.bsModern,
					bsTraditional: e.bsTraditional
				}));
				const localRes = await localEngine.translate({
					text: trimmed,
					direction,
					style,
					glossary: matchedWords,
					examples: phraseExamples
				});
				if (controller.signal.aborted) return;
				const localText = localRes.translation || '(keine Ausgabe)';
				const localCheck =
					direction === 'de-to-bs'
						? checkDialectOutput(localText, style, trimmed)
						: checkBsToDeOutput(localText, trimmed, matchedWords);
				const otherStyleTranslation =
					direction === 'de-to-bs'
						? convertBaselStyle(
								localText,
								style === 'traditional' ? 'modern' : 'traditional',
								matchedWords
							)
						: undefined;
				const analysis = analyzeBaselLinguistics({
					sourceText: trimmed,
					targetText: localText,
					direction,
					style,
					matchedGlossary: matchedWords
				});
				result = {
					translation: localText,
					otherStyleTranslation,
					grammarNotes: analysis.grammarNote
						? `${analysis.grammarNote} (100 % lokal via ${localRes.device.toUpperCase()})`
						: `100 % lokal auf deinem Gerät (${localRes.device.toUpperCase()}).`,
					source: `browser-${localRes.device}`,
					qualityStatus: localCheck.ok ? 'unverified' : 'uncertain',
					qualityWarnings: localCheck.ok ? undefined : localCheck.violations.map((v) => v.hint),
					modelName: localRes.modelId,
					matchedGlossary: ranked.matchedGlossary
				};
				lastTranslatedKey = requestKey;
				saveRecent(trimmed);
				return;
			}

			// Offline fast path
			if (!pwa.isOnline) {
				const pool = cachedAllEntries.length > 0 ? cachedAllEntries : entries;
				result = translateOffline(trimmed, direction, style, pool);
				lastTranslatedKey = requestKey;
				saveRecent(trimmed);
				return;
			}

			const res = await fetch('/api/translate', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ text: trimmed, direction, style }),
				signal: controller.signal
			});
			const payload = await res.json();
			if (controller.signal.aborted) return;
			if (!res.ok) {
				throw new Error(payload.error ?? 'Übersetzung fehlgeschlagen.');
			}
			result = payload;
			lastTranslatedKey = requestKey;
			saveRecent(trimmed);
		} catch (err) {
			if (err instanceof DOMException && err.name === 'AbortError') return;
			// Graceful offline fallback if network drops mid-request
			if (!navigator.onLine) {
				const pool = cachedAllEntries.length > 0 ? cachedAllEntries : entries;
				result = translateOffline(trimmed, direction, style, pool);
			} else {
				errorMessage = err instanceof Error ? err.message : 'Übersetzung fehlgeschlagen.';
			}
		} finally {
			if (translateAbort === controller) {
				translating = false;
			}
		}
	}

	async function copyTranslation() {
		if (!displayedTranslation) return;
		try {
			await navigator.clipboard.writeText(displayedTranslation);
			copied = true;
			setTimeout(() => (copied = false), 1500);
		} catch {
			// Ignore clipboard errors
		}
	}

	async function confirmCurrentTranslation() {
		const src = inputText.trim();
		const out = displayedTranslation.trim();
		if (!result || !src || !out || confirming || isCurrentConfirmed) return;

		const key = currentConfirmKey;
		confirming = true;
		try {
			// Existing dictionary entry -> direct positive upvote
			if (result.matchedEntryId) {
				await handleVote(result.matchedEntryId, 'up');
				confirmedKeys = { ...confirmedKeys, [key]: true };
				showToast('Danke! Übersetzung als korrekt bestätigt.');
				return;
			}

			// New AI / ONNX / offline translation -> submit directly as confirmed entry
			if (!pwa.isOnline) {
				showToast('Offline – Bestätigung wird online unterstützt.');
				return;
			}

			const other = (result.otherStyleTranslation ?? '').trim();
			let de = '';
			let bsModern = '';
			let bsTraditional = '';

			if (direction === 'de-to-bs') {
				de = src;
				bsModern = style === 'modern' ? out : other || convertBaselStyle(out, 'modern');
				bsTraditional =
					style === 'traditional' ? out : other || convertBaselStyle(out, 'traditional');
			} else {
				de = out;
				bsModern = style === 'modern' ? src : convertBaselStyle(src, 'modern');
				bsTraditional = style === 'traditional' ? src : convertBaselStyle(src, 'traditional');
			}

			const entryType = de.includes(' ') ? 'phrase' : 'word';
			const sourceLabel = result.modelName ? ` (${result.modelName})` : '';
			const res = await fetch('/api/entries', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					de,
					bsModern,
					bsTraditional,
					entryType,
					notes: `Übersetzung per «Passt»-Button bestätigt${sourceLabel}.`,
					authorName: 'Community',
					licenseAccepted: true
				})
			});

			const payload = await res.json().catch(() => ({}));
			if (!res.ok) {
				showToast(payload?.error || 'Konnte Bestätigung nicht speichern.');
				return;
			}

			confirmedKeys = { ...confirmedKeys, [key]: true };
			if (payload.pending) {
				showToast('Danke! Übersetzung bestätigt & zur Freigabe eingereicht.');
			} else {
				showToast('Bestätigt & direkt ins Wörterbuch übernommen!');
				void refreshEntries();
			}
		} catch {
			showToast('Netzwerkfehler – bitte erneut versuchen.');
		} finally {
			confirming = false;
		}
	}

	function isVerifiedSource(source: string): boolean {
		return source === 'community-exact' || source === 'offline-exact';
	}

	function isAiSource(source: string): boolean {
		return (
			source === 'server-local-onnx' ||
			source === 'server-llm' ||
			source === 'browser-webgpu' ||
			source === 'browser-wasm'
		);
	}

	function openCorrectionSheet(entry?: GlossaryLikeEntry | null) {
		if (entry) {
			sheetContext = {
				mode: 'correction',
				direction: 'de-to-bs',
				style,
				entry
			};
			sheetOpen = true;
			return;
		}

		// Correcting an unverified AI / fallback translation creates a dictionary entry directly
		if (result && !isVerifiedSource(result.source)) {
			const src = inputText.trim();
			const out = displayedTranslation.trim();
			const other = (result.otherStyleTranslation ?? '').trim();

			sheetContext =
				direction === 'de-to-bs'
					? {
							mode: 'entry',
							direction,
							style,
							prefillDe: src,
							prefillModern: style === 'modern' ? out : other,
							prefillTraditional: style === 'traditional' ? out : other,
							fromAiCorrection: true
						}
					: {
							mode: 'entry',
							direction,
							style,
							prefillDe: out,
							prefillModern: src,
							prefillTraditional: '',
							fromAiCorrection: true
						};
			sheetOpen = true;
			return;
		}

		sheetContext = {
			mode: 'correction',
			direction,
			style,
			sourceText: inputText.trim(),
			currentTranslation: displayedTranslation
		};
		sheetOpen = true;
	}

	function openVariantSheet(entry?: GlossaryLikeEntry | null) {
		sheetContext = entry
			? {
					mode: 'variant',
					direction: 'de-to-bs',
					style,
					entry
				}
			: {
					mode: 'variant',
					direction,
					style,
					sourceText: inputText.trim(),
					currentTranslation: displayedTranslation
				};
		sheetOpen = true;
	}

	function openNewEntrySheet(prefillDe = '') {
		sheetContext = {
			mode: 'entry',
			sourceText: prefillDe
		};
		sheetOpen = true;
	}

	function loadIntoTranslator(text: string) {
		direction = 'de-to-bs';
		inputText = text;
		void runTranslate();
		document.getElementById('uebersetzer')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}

	function scheduleSearch() {
		if (searchTimer) clearTimeout(searchTimer);
		searchTimer = setTimeout(() => {
			void refreshEntries(searchQuery, activeTypeFilter, false);
		}, 180);
	}

	async function refreshEntries(
		query = searchQuery,
		type = activeTypeFilter,
		append = false
	) {
		searchAbort?.abort();
		const controller = new AbortController();
		searchAbort = controller;

		if (append) {
			loadingMore = true;
		} else {
			loadingEntries = true;
		}

		// Offline client-side filter fallback
		if (!pwa.isOnline) {
			const pool = cachedAllEntries.length > 0 ? cachedAllEntries : data.entries;
			const q = query.trim().toLowerCase();
			let filtered = pool;
			if (type === 'phrase') filtered = filtered.filter((e) => e.entryType === 'phrase');
			if (type === 'lexicon')
				filtered = filtered.filter((e) => e.entryType === 'word' || e.entryType === 'idiom');
			if (q) {
				filtered = filtered.filter(
					(e) =>
						e.de.toLowerCase().includes(q) ||
						e.bsModern.toLowerCase().includes(q) ||
						e.bsTraditional.toLowerCase().includes(q) ||
						e.variantsModern.some((v) => v.toLowerCase().includes(q)) ||
						e.variantsTraditional.some((v) => v.toLowerCase().includes(q))
				);
			}
			entriesOverride = filtered;
			hasMoreOverride = false;
			loadingEntries = false;
			loadingMore = false;
			return;
		}

		try {
			const params = new URLSearchParams();
			if (query.trim()) params.set('q', query.trim());
			if (type !== 'all') params.set('type', type);
			params.set('limit', '40');
			if (append) params.set('offset', String(entries.length));

			const res = await fetch(`/api/entries?${params.toString()}`, {
				signal: controller.signal
			});
			if (!res.ok || controller.signal.aborted) return;
			const payload = await res.json();
			entriesOverride = append ? [...entries, ...payload.entries] : payload.entries;
			if (payload.counts) countsOverride = payload.counts;
			hasMoreOverride = Boolean(payload.hasMore);
		} catch (err) {
			if (err instanceof DOMException && err.name === 'AbortError') return;
		} finally {
			if (searchAbort === controller) {
				loadingEntries = false;
				loadingMore = false;
			}
		}
	}

	async function handleVote(id: number, vote: 'up' | 'down') {
		if (votedIds[id]) return;
		votedIds = { ...votedIds, [id]: vote };
		try {
			const res = await fetch(`/api/entries/${id}/vote`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ vote })
			});
			if (res.ok) {
				const { entry } = await res.json();
				entriesOverride = entries.map((e) => (e.id === id ? entry : e));
			}
		} catch {
			// Ignore network errors
		}
	}

	async function handleFlag(id: number) {
		if (flaggedIds[id]) return;
		flaggedIds = { ...flaggedIds, [id]: true };
		try {
			const res = await fetch(`/api/entries/${id}/flag`, { method: 'POST' });
			if (res.ok) {
				const payload = await res.json();
				if (payload.hidden) {
					entriesOverride = entries.filter((e) => e.id !== id);
				}
				showToast('Eintrag gemeldet – wird geprüft.');
			}
		} catch {
			// Ignore network errors
		}
	}

	function sourceLabel(source: string): string {
		switch (source) {
			case 'community-exact':
				return 'Geprüft';
			case 'server-local-onnx':
				return 'Bebbisch-MT · Server';
			case 'server-llm':
				return 'KI + Wörterbuch';
			case 'browser-webgpu':
				return 'Lokal · WebGPU';
			case 'browser-wasm':
				return 'Lokal · WASM';
			case 'offline-exact':
			case 'offline-glossary':
				return 'Offline';
			default:
				return 'Wörterbuch';
		}
	}
</script>

<!-- Translator Section (Immediately Above the Fold) -->
<section id="uebersetzer" class="mx-auto max-w-5xl px-4 pb-8 pt-4 sm:px-6 sm:pb-12 sm:pt-7">
	<!-- Minimal Header with Calm «Beta · Bebbisch lernt» Notice -->
	<div class="mb-3.5 sm:mb-5">
		<div class="flex items-baseline justify-between gap-3">
			<div class="flex flex-wrap items-center gap-2">
				<h1 class="text-xl font-extrabold tracking-tight text-basel-ink sm:text-2xl">
					Baseldütsch &amp; Baseldytsch
				</h1>
				<button
					type="button"
					onclick={() => (showBetaInfo = !showBetaInfo)}
					aria-expanded={showBetaInfo}
					aria-controls="beta-learning-details"
					class="inline-flex items-center gap-1.5 rounded-full border border-amber-200/90 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-amber-900 transition hover:border-amber-300 hover:bg-amber-100/80 cursor-pointer"
				>
					<span>Bebbisch lernt</span>
				</button>
			</div>
			<span class="shrink-0 text-xs font-medium text-stone-400 tabular-nums">
				{counts.total} Einträge
			</span>
		</div>
		<p class="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs leading-relaxed text-stone-500">
			<span>
				Unser eigenes Basler Sprachmodell lernt aktiv dazu – bestätige Treffer mit
				<strong class="font-medium text-stone-700">«Passt»</strong> oder verbessere sie mit
				<strong class="font-medium text-stone-700">«Korrigieren»</strong>.
			</span>
			<button
				type="button"
				onclick={() => (showBetaInfo = !showBetaInfo)}
				aria-expanded={showBetaInfo}
				aria-controls="beta-learning-details"
				class="inline-flex items-center gap-1 font-semibold text-stone-600 underline decoration-stone-300 underline-offset-2 transition hover:text-basel-ink hover:decoration-stone-500 cursor-pointer"
			>
				<span>Wie lernt Bebbisch?</span>
				<svg
					class="h-3.5 w-3.5 transition-transform duration-150 {showBetaInfo ? 'rotate-180' : ''}"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					aria-hidden="true"
				>
					<path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7" />
				</svg>
			</button>
		</p>

		{#if showBetaInfo}
			<div
				id="beta-learning-details"
				class="mt-2.5 rounded-2xl border border-amber-200/70 bg-amber-50/45 px-4 py-3 text-xs leading-relaxed text-stone-600"
			>
				<ul class="space-y-1.5">
					<li class="flex items-start gap-2">
						<span class="mt-0.5 inline-flex shrink-0 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
							✓ Geprüft
						</span>
						<span>
							<strong class="font-semibold text-basel-ink">Community-Wörterbuch:</strong>
							Bekannte Wörter und Wendungen kommen sofort und geprüft direkt aus unserer Basler Sammlung.
						</span>
					</li>
					<li class="flex items-start gap-2">
						<span class="mt-0.5 inline-flex shrink-0 rounded-full bg-stone-200/80 px-1.5 py-0.5 text-[10px] font-semibold text-stone-700">
							Lokal-KI
						</span>
						<span>
							<strong class="font-semibold text-basel-ink">Eigenes offenes Sprachmodell:</strong>
							Freie Sätze übersetzt unser eigenes Open-Source-Modell (<code class="font-mono text-[11px]">Bebbisch-MT</code>) direkt auf diesem Server oder offline auf deinem Gerät – ohne fremde KI-Anbieter. Deshalb kann es bei ungewohnten Formulierungen noch Fehler machen.
						</span>
					</li>
					<li class="flex items-start gap-2">
						<span class="mt-0.5 inline-flex shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
							Mithelfen
						</span>
						<span>
							<strong class="font-semibold text-basel-ink">Jeder Klick verbessert die nächste Version:</strong>
							Bestätigungen mit <strong class="font-medium text-basel-ink">«Passt»</strong>, neue <strong class="font-medium text-basel-ink">«+ Variante»</strong>-Einträge und <strong class="font-medium text-basel-ink">«Korrigieren»</strong>-Vorschläge erweitern das offene Wörterbuch (CC BY-SA 4.0) und fliessen ins nächste Modell-Training ein.
						</span>
					</li>
				</ul>
				<div class="mt-2.5 border-t border-amber-200/70 pt-2">
					<a
						href="/trainieren"
						class="inline-flex items-center gap-1 font-semibold text-basel-ink underline decoration-amber-400 underline-offset-2 transition hover:text-basel-red"
					>
						<span>Direkt Wörter &amp; Sätze auf der Trainings-Seite mittrainieren →</span>
					</a>
				</div>
			</div>
		{/if}
	</div>

	<!-- Translator Canvas -->
	<div class="overflow-hidden rounded-3xl border border-hairline bg-white shadow-[0_2px_12px_-4px_rgba(20,20,19,0.06)]">
		<!-- Compact Control Bar -->
		<div class="flex flex-wrap items-center justify-between gap-2 border-b border-hairline bg-paper/75 px-3 py-2.5 sm:px-5">
			<!-- Direction Switcher -->
			<div class="flex items-center gap-1.5">
				<span class="text-xs font-semibold text-basel-ink sm:text-sm">
					{direction === 'de-to-bs' ? 'Hochdeutsch' : 'Basler Mundart'}
				</span>
				<button
					type="button"
					onclick={swapDirection}
					title="Richtung tauschen"
					aria-label="Übersetzungsrichtung tauschen"
					class="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-hairline bg-white text-stone-700 shadow-2xs transition hover:bg-surface-subtle hover:text-basel-ink active:scale-95 cursor-pointer"
				>
					<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
						<path stroke-linecap="round" stroke-linejoin="round" d="M7 16l-4-4m0 0l4-4m-4 4h18m-4 4l4-4m0 0l-4-4" />
					</svg>
				</button>
				<span class="text-xs font-semibold text-basel-ink sm:text-sm">
					{direction === 'de-to-bs' ? 'Basler Mundart' : 'Hochdeutsch'}
				</span>
			</div>

			<!-- Dialect Style + Engine Controls -->
			<div class="flex flex-wrap items-center gap-2">
				{#if direction === 'de-to-bs'}
					<div
						class="inline-flex rounded-xl border border-hairline bg-white p-0.5 text-xs font-semibold shadow-2xs"
						role="group"
						aria-label="Dialektstil"
					>
						<button
							type="button"
							onclick={() => switchStyle('modern')}
							title="Modernes Baseldütsch"
							class="min-h-9 whitespace-nowrap rounded-lg px-3 transition cursor-pointer {style === 'modern'
								? 'bg-basel-ink text-white'
								: 'text-stone-600 hover:text-basel-ink'}"
						>
							Modern
						</button>
						<button
							type="button"
							onclick={() => switchStyle('traditional')}
							title="Traditionelles Baseldytsch"
							class="min-h-9 whitespace-nowrap rounded-lg px-3 transition cursor-pointer {style === 'traditional'
								? 'bg-basel-red text-white'
								: 'text-stone-600 hover:text-basel-ink'}"
						>
							Traditionell
						</button>
					</div>
				{/if}

				<div
					class="inline-flex rounded-xl border border-hairline bg-white p-0.5 text-xs font-semibold shadow-2xs"
					role="group"
					aria-label="Übersetzungsmodus"
				>
					<button
						type="button"
						onclick={() => {
							engine = 'server';
							if (inputText.trim()) void runTranslate();
						}}
						title="Eigenes Bebbisch-Sprachmodell auf diesem Server – sofort bereit"
						class="min-h-9 whitespace-nowrap rounded-lg px-2.5 transition cursor-pointer {engine === 'server'
							? 'bg-basel-ink text-white'
							: 'text-stone-600 hover:text-basel-ink'}"
					>
						Online
					</button>
					<button
						type="button"
						onclick={() => (engine = 'browser')}
						title="100 % offline direkt in deinem Browser ({hasWebGpu ? 'WebGPU' : 'WASM'})"
						class="inline-flex min-h-9 items-center gap-1 whitespace-nowrap rounded-lg px-2.5 transition cursor-pointer {engine === 'browser'
							? 'bg-emerald-700 text-white'
							: 'text-stone-600 hover:text-basel-ink'}"
					>
						<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
							<path stroke-linecap="round" stroke-linejoin="round" d="M12 3l7 4v5c0 5-3.5 8-7 9-3.5-1-7-4-7-9V7l7-4z" />
						</svg>
						<span>Lokal</span>
					</button>
				</div>
			</div>
		</div>

		<!-- Slim Local Browser AI Status Bar (only when Lokal mode is selected) -->
		{#if engine === 'browser'}
			<div class="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-200/70 bg-emerald-50/70 px-4 py-2 text-xs text-emerald-900 sm:px-5">
				<span class="truncate">
					<strong>100 % privat auf deinem Gerät</strong>
					({localDevice ? localDevice.toUpperCase() : hasWebGpu ? 'WebGPU' : 'WASM'})
					{#if localStatusMessage}
						· {localStatusMessage}
					{/if}
				</span>
				{#if localState === 'idle'}
					<button
						type="button"
						onclick={() => localEngine?.preload()}
						class="min-h-8 shrink-0 rounded-lg bg-emerald-700 px-3 font-semibold text-white hover:bg-emerald-800 transition cursor-pointer"
					>
						Modell laden
					</button>
				{:else if localState === 'loading' && localProgress !== undefined}
					<div class="h-1.5 w-28 overflow-hidden rounded-full bg-emerald-200">
						<div class="h-full bg-emerald-700 transition-all" style="width: {localProgress}%"></div>
					</div>
				{:else if localState === 'ready'}
					<span class="font-semibold text-emerald-700">Bereit ✓</span>
				{/if}
			</div>
		{/if}

		<!-- Dual Pane Input / Output -->
		<div class="grid divide-y divide-hairline md:grid-cols-2 md:divide-x md:divide-y-0">
			<!-- INPUT PANE -->
			<div class="flex flex-col p-4 sm:p-5">
				<div class="mb-1.5 flex items-center justify-between gap-2">
					<label
						for="source-input"
						class="text-[11px] font-semibold uppercase tracking-wider text-stone-400"
					>
						{direction === 'de-to-bs' ? 'Hochdeutsch' : 'Basler Mundart'}
					</label>

					<div class="flex items-center gap-1">
						{#if supportsSpeech}
							<button
								type="button"
								onclick={toggleVoiceInput}
								title={listening ? 'Aufnahme stoppen' : 'Sprechen'}
								aria-label={listening ? 'Spracheingabe stoppen' : 'Spracheingabe starten'}
								class="inline-flex h-9 w-9 items-center justify-center rounded-xl transition cursor-pointer {listening
									? 'bg-basel-red text-white animate-pulse'
									: 'text-stone-400 hover:bg-surface-subtle hover:text-basel-ink'}"
							>
								<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
									<path stroke-linecap="round" stroke-linejoin="round" d="M12 3a3 3 0 00-3 3v6a3 3 0 006 0V6a3 3 0 00-3-3z" />
									<path stroke-linecap="round" stroke-linejoin="round" d="M19 10v2a7 7 0 01-14 0v-2m7 9v3m-3 0h6" />
								</svg>
							</button>
						{/if}

						{#if inputText.length > 0}
							<button
								type="button"
								onclick={clearInput}
								title="Leeren"
								aria-label="Eingabe leeren"
								class="inline-flex h-9 w-9 items-center justify-center rounded-xl text-stone-400 transition hover:bg-surface-subtle hover:text-basel-ink cursor-pointer"
							>
								<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
									<path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
								</svg>
							</button>
						{/if}
					</div>
				</div>

				<textarea
					id="source-input"
					bind:this={inputEl}
					bind:value={inputText}
					oninput={scheduleLiveTranslate}
					rows="4"
					maxlength="2000"
					placeholder={direction === 'de-to-bs'
						? 'Wort oder Satz eingeben…'
						: 'Uf Baseldütsch schrybe…'}
					onkeydown={(e) => {
						if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
							e.preventDefault();
							void runTranslate();
						}
					}}
					class="min-h-24 w-full flex-1 resize-none border-0 bg-transparent text-lg leading-relaxed text-basel-ink placeholder:text-stone-400 focus:outline-none sm:min-h-32 sm:text-xl"
				></textarea>

				<!-- Bottom Input Bar -->
				<div class="mt-2 flex items-center justify-between gap-2 pt-2">
					<span class="text-xs text-stone-400 tabular-nums">
						{#if inputText.length > 0}
							{inputText.length} / 2000
						{:else}
							Übersetzt nach Wortende oder Pause
						{/if}
					</span>

					<button
						type="button"
						disabled={translating || !inputText.trim()}
						onclick={() => void runTranslate()}
						title="Sofort übersetzen (Ctrl/⌘ + Enter)"
						class="inline-flex min-h-10 items-center justify-center rounded-xl bg-basel-ink px-4 text-xs font-semibold text-white transition hover:bg-stone-800 disabled:opacity-30 cursor-pointer"
					>
						{translating ? 'Übersetze…' : 'Übersetzen'}
					</button>
				</div>
			</div>

			<!-- OUTPUT PANE -->
			<div class="flex flex-col bg-paper/55 p-4 sm:p-5">
				<div class="mb-1.5 flex items-center justify-between gap-2">
					<span class="text-[11px] font-semibold uppercase tracking-wider {direction === 'de-to-bs' && style === 'traditional' ? 'text-basel-red/80' : 'text-stone-400'}">
						{#if direction === 'bs-to-de'}
							Hochdeutsch
						{:else if style === 'traditional'}
							Traditionell · Baseldytsch
						{:else}
							Modern · Baseldütsch
						{/if}
					</span>

					{#if result}
						<div class="flex flex-wrap items-center justify-end gap-1.5">
							{#if isVerifiedSource(result.source)}
								<span
									class="inline-flex items-center gap-1 rounded-full border border-emerald-200/80 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800"
								>
									<span>✓</span>
									<span>{sourceLabel(result.source)}</span>
								</span>
							{:else}
								<span class="rounded-full bg-surface-subtle px-2.5 py-0.5 text-[11px] font-medium text-stone-600">
									{sourceLabel(result.source)}
								</span>
								{#if result.qualityStatus === 'uncertain'}
									<span
										class="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-rose-800"
										title="Mögliche Nicht-Basler oder stilfremde Form erkannt"
									>
										Unsicher · nicht geprüft
									</span>
								{:else if isAiSource(result.source)}
									<span
										class="inline-flex items-center rounded-full border border-amber-200/80 bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-900"
									>
										KI-Vorschlag, nicht geprüft
									</span>
								{:else}
									<span
										class="inline-flex items-center rounded-full border border-stone-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-stone-500"
									>
										Automatisch, nicht geprüft
									</span>
								{/if}
							{/if}
						</div>
					{/if}
				</div>

				<div class="flex-1" aria-live="polite">
					{#if errorMessage}
						<div class="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800">
							{errorMessage}
						</div>
					{:else if translating && !result}
						<div class="animate-pulse space-y-2.5 py-2">
							<div class="h-6 w-3/4 rounded-lg bg-stone-200/80"></div>
							<div class="h-5 w-1/2 rounded-lg bg-stone-200/60"></div>
						</div>
					{:else if result}
						{#if activeDirectionHint}
							<div
								role="note"
								class="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200/90 bg-sky-50/80 px-3 py-2 text-xs text-sky-950"
							>
								<span class="min-w-0 flex-1">
									Meintest du
									<strong class="font-semibold">
										{activeDirectionHint.suggestedDirection === 'bs-to-de'
											? 'Basler Mundart → Hochdeutsch'
											: 'Hochdeutsch → Basler Mundart'}
									</strong>
									(<span class="font-medium">{activeDirectionHint.matchedTerm}</span> =
									<span class="font-medium">{activeDirectionHint.translatedTerm}</span>)?
								</span>
								<button
									type="button"
									onclick={() => applyDirectionHint(activeDirectionHint.suggestedDirection)}
									class="shrink-0 rounded-lg border border-sky-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-sky-900 transition hover:bg-sky-100 cursor-pointer"
								>
									Richtung wechseln
								</button>
							</div>
						{/if}

						<!-- Main Translation -->
						<p
							class="text-xl font-semibold leading-snug tracking-tight text-basel-ink whitespace-pre-wrap transition-opacity sm:text-2xl {translating
								? 'opacity-50'
								: 'opacity-100'}"
						>
							{displayedTranslation}
						</p>

						<!-- Dialect Quality Warning Banner when output remains uncertain after retry -->
						{#if result.qualityStatus === 'uncertain'}
							<div
								role="note"
								class="mt-3 flex flex-wrap items-start justify-between gap-2 rounded-xl border border-rose-200/90 bg-rose-50/75 px-3 py-2 text-xs text-rose-900"
							>
								<div class="min-w-0 flex-1 space-y-0.5">
									<div class="font-semibold">Unsichere KI-Übersetzung – bitte prüfen:</div>
									{#if result.qualityWarnings && result.qualityWarnings.length > 0}
										<div class="text-rose-800/90">
											{result.qualityWarnings.join(' · ')}
										</div>
									{/if}
								</div>
								<button
									type="button"
									onclick={() => openCorrectionSheet()}
									class="shrink-0 rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-800 transition hover:bg-rose-100 cursor-pointer"
								>
									Korrigieren
								</button>
							</div>
						{/if}

						<!-- Click-to-Swap Variants Strip -->
						{#if activeVariants.length > 0}
							<div class="mt-3 flex flex-wrap items-center gap-1.5">
								<span class="text-[11px] font-medium text-stone-400 mr-0.5">Auch gesagt:</span>
								{#each activeVariants as variant}
									<button
										type="button"
										onclick={() => {
											selectedVariant = variant === result?.translation ? null : variant;
										}}
										title="Anklicken zum Übernehmen"
										class="inline-flex min-h-8 items-center rounded-full border border-hairline bg-white px-3 py-1 text-xs font-medium text-stone-700 transition hover:border-basel-ink hover:text-basel-ink cursor-pointer"
									>
										{variant}
									</button>
								{/each}
							</div>
						{/if}

						<!-- Clean Dialect Compare Strip (NO nested card!) -->
						{#if result.otherStyleTranslation && direction === 'de-to-bs'}
							<div class="mt-4 flex items-baseline justify-between gap-3 border-t border-hairline/80 pt-3">
								<div class="min-w-0">
									<span class="block text-[11px] font-semibold uppercase tracking-wider {style === 'traditional' ? 'text-stone-400' : 'text-basel-red/75'}">
										{style === 'traditional' ? 'Modern' : 'Traditionell'}
									</span>
									<p class="mt-0.5 text-sm font-medium text-stone-700">
										{result.otherStyleTranslation}
									</p>
								</div>
								<button
									type="button"
									onclick={() => switchStyle(style === 'traditional' ? 'modern' : 'traditional')}
									class="inline-flex min-h-9 shrink-0 items-center rounded-lg px-2.5 text-xs font-semibold text-stone-500 transition hover:bg-surface-subtle hover:text-basel-ink cursor-pointer"
								>
									Wechseln
								</button>
							</div>
						{/if}

						<!-- Interactive Matched Word Tokens (click to inspect variants & edit!) -->
						{#if result.matchedGlossary && result.matchedGlossary.length > 0}
							<div class="mt-3.5 border-t border-hairline/80 pt-3">
								<div class="flex flex-wrap items-center gap-1.5">
									<span class="text-[11px] font-medium text-stone-400 mr-0.5">Wörter:</span>
									{#each result.matchedGlossary.slice(0, 6) as term (term.id)}
										{@const varCount = getUniqueVariants(
											style === 'traditional' ? term.bsTraditional : term.bsModern,
											style === 'traditional' ? term.variantsTraditional : term.variantsModern
										).length}
										{@const active = inspectedWord?.id === term.id}
										<button
											type="button"
											onclick={() => (inspectedWord = active ? null : term)}
											class="inline-flex min-h-8 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs transition cursor-pointer {active
												? 'border-basel-ink bg-basel-ink text-white'
												: 'border-hairline bg-white text-stone-700 hover:border-stone-400'}"
										>
											{#if direction === 'bs-to-de'}
												<span class={active ? 'text-stone-300' : 'text-stone-400'}>
													{style === 'traditional' ? term.bsTraditional : term.bsModern}
												</span>
												<span>→</span>
												<strong class="font-semibold">{term.de}</strong>
											{:else}
												<span class={active ? 'text-stone-300' : 'text-stone-400'}>{term.de}</span>
												<span>→</span>
												<strong class="font-semibold">
													{style === 'traditional' ? term.bsTraditional : term.bsModern}
												</strong>
											{/if}
											{#if varCount > 0}
												<span
													class="rounded-full px-1.5 text-[10px] font-bold {active
														? 'bg-white/20 text-white'
														: 'bg-surface-subtle text-stone-500'}"
												>
													+{varCount}
												</span>
											{/if}
										</button>
									{/each}
								</div>

								{#if inspectedWord}
									<WordInspector
										entry={inspectedWord}
										onClose={() => (inspectedWord = null)}
										onAddVariant={(e) => openVariantSheet(e)}
										onCorrect={(e) => openCorrectionSheet(e)}
										onUseWord={(w) => loadIntoTranslator(w)}
									/>
								{/if}
							</div>
						{/if}

						<!-- Calm Linguistic Footnote -->
						{#if result.grammarNotes}
							<p class="mt-3.5 text-xs leading-relaxed text-stone-500">
								{result.grammarNotes}
							</p>
						{/if}
					{:else}
						<!-- Calm Empty State -->
						<div class="flex h-full min-h-24 items-center text-sm text-stone-400 sm:min-h-32">
							{#if engine === 'browser' && localState !== 'ready'}
								Lade oben einmalig das lokale Modell, dann übersetzt Bebbisch 100 % offline.
							{:else}
								Übersetzung erscheint nach einem Wort oder kurzer Pause.
							{/if}
						</div>
					{/if}
				</div>

				<!-- Output Action Bar (≥40px touch targets) -->
				{#if result}
					<div class="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-hairline/80 pt-3">
						<div class="flex flex-wrap items-center gap-1.5">
							<button
								type="button"
								onclick={confirmCurrentTranslation}
								disabled={confirming || isCurrentConfirmed}
								title={isCurrentConfirmed
									? 'Übersetzung bereits bestätigt'
									: 'Übersetzung als korrekt bestätigen (CC BY-SA 4.0)'}
								class="inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition {isCurrentConfirmed
									? 'border-emerald-300 bg-emerald-50 text-emerald-800 cursor-default'
									: 'border-emerald-200 bg-emerald-50/70 text-emerald-800 hover:border-emerald-300 hover:bg-emerald-100/80 cursor-pointer disabled:opacity-60'}"
							>
								<svg
									class="h-3.5 w-3.5"
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									stroke-width="2.5"
									stroke-linecap="round"
									stroke-linejoin="round"
									aria-hidden="true"
								>
									<path d="M20 6 9 17l-5-5" />
								</svg>
								{confirming ? 'Speichere…' : isCurrentConfirmed ? 'Bestätigt' : 'Passt'}
							</button>
							<button
								type="button"
								onclick={() => openVariantSheet()}
								class="inline-flex min-h-10 items-center gap-1 rounded-xl px-3 text-xs font-semibold text-stone-700 transition hover:bg-white hover:text-basel-ink cursor-pointer"
							>
								+ Variante
							</button>
							<button
								type="button"
								onclick={() => openCorrectionSheet()}
								class="inline-flex min-h-10 items-center gap-1 rounded-xl px-3 text-xs font-semibold text-stone-600 transition hover:bg-white hover:text-basel-ink cursor-pointer"
							>
								Korrigieren
							</button>
						</div>

						<button
							type="button"
							onclick={copyTranslation}
							class="inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold transition cursor-pointer {copied
								? 'border-emerald-300 bg-emerald-50 text-emerald-800'
								: 'border-hairline bg-white text-basel-ink hover:bg-surface-subtle'}"
						>
							{copied ? 'Kopiert ✓' : 'Kopieren'}
						</button>
					</div>
				{/if}
			</div>
		</div>
	</div>

	<!-- Single-Row Horizontal Quick Chips (Examples & Local History — visible cleanly when empty) -->
	{#if !inputText.trim()}
		<div class="mt-3 flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
			{#if recentInputs.length > 0}
				<span class="shrink-0 text-[11px] font-semibold uppercase tracking-wider text-stone-400">
					Zuletzt
				</span>
				{#each recentInputs as item}
					<button
						type="button"
						onclick={() => loadIntoTranslator(item)}
						class="inline-flex min-h-9 shrink-0 items-center rounded-full border border-hairline bg-surface-subtle/70 px-3 text-xs font-medium text-stone-700 transition hover:border-stone-400 hover:bg-white cursor-pointer"
					>
						{item}
					</button>
				{/each}
				<span class="mx-1 h-4 w-px shrink-0 bg-hairline"></span>
			{/if}

			<span class="shrink-0 text-[11px] font-semibold uppercase tracking-wider text-stone-400">
				Beispiele
			</span>
			{#each quickExamples as ex}
				<button
					type="button"
					onclick={() => loadIntoTranslator(ex)}
					class="inline-flex min-h-9 shrink-0 items-center rounded-full border border-hairline bg-white px-3 text-xs font-medium text-stone-700 transition hover:border-basel-ink hover:text-basel-ink cursor-pointer"
				>
					{ex}
				</button>
			{/each}
		</div>
	{/if}
</section>

<!-- Dictionary / Wörterbuch Section -->
<section id="woerterbuch" class="border-t border-hairline bg-white/75 py-10 sm:py-12">
	<div class="mx-auto max-w-5xl px-4 sm:px-6">
		<!-- Section Header -->
		<div class="mb-5 flex items-center justify-between gap-3">
			<div class="flex items-baseline gap-2.5">
				<h2 class="text-xl font-extrabold tracking-tight text-basel-ink sm:text-2xl">
					Wörterbuch
				</h2>
				<span class="text-xs font-medium text-stone-400 tabular-nums">
					{counts.total}
				</span>
			</div>

			<button
				type="button"
				onclick={() => openNewEntrySheet()}
				class="inline-flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-basel-ink px-4 text-xs font-semibold text-white shadow-2xs transition hover:bg-stone-800 cursor-pointer sm:text-sm"
			>
				<span>+ Beitragen</span>
			</button>
		</div>

		<!-- Filter Pills & Search -->
		<div class="mb-5 flex flex-col gap-2.5 sm:flex-row sm:items-center">
			<div
				class="inline-flex shrink-0 rounded-xl border border-hairline bg-paper p-0.5 text-xs font-semibold"
				role="tablist"
				aria-label="Einträge filtern"
			>
				<button
					type="button"
					role="tab"
					aria-selected={activeTypeFilter === 'all'}
					onclick={() => {
						activeTypeFilter = 'all';
						void refreshEntries(searchQuery, 'all', false);
					}}
					class="min-h-9 whitespace-nowrap rounded-lg px-3 tabular-nums transition cursor-pointer {activeTypeFilter === 'all'
						? 'bg-basel-ink text-white'
						: 'text-stone-600 hover:text-basel-ink'}"
				>
					Alle ({counts.total})
				</button>
				<button
					type="button"
					role="tab"
					aria-selected={activeTypeFilter === 'lexicon'}
					onclick={() => {
						activeTypeFilter = 'lexicon';
						void refreshEntries(searchQuery, 'lexicon', false);
					}}
					class="min-h-9 whitespace-nowrap rounded-lg px-3 tabular-nums transition cursor-pointer {activeTypeFilter === 'lexicon'
						? 'bg-basel-ink text-white'
						: 'text-stone-600 hover:text-basel-ink'}"
				>
					Wörter ({counts.words + counts.idioms})
				</button>
				<button
					type="button"
					role="tab"
					aria-selected={activeTypeFilter === 'phrase'}
					onclick={() => {
						activeTypeFilter = 'phrase';
						void refreshEntries(searchQuery, 'phrase', false);
					}}
					class="min-h-9 whitespace-nowrap rounded-lg px-3 tabular-nums transition cursor-pointer {activeTypeFilter === 'phrase'
						? 'bg-basel-ink text-white'
						: 'text-stone-600 hover:text-basel-ink'}"
				>
					Sätze ({counts.phrases})
				</button>
			</div>

			<!-- Search Input with instant clear -->
			<div class="relative flex-1">
				<svg
					class="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
				>
					<circle cx="11" cy="11" r="7" />
					<path stroke-linecap="round" d="M20 20l-3.5-3.5" />
				</svg>
				<input
					type="search"
					bind:value={searchQuery}
					oninput={scheduleSearch}
					placeholder="Wort, Satz oder Variante suchen…"
					aria-label="Im Wörterbuch suchen"
					class="min-h-10 w-full rounded-xl border border-hairline bg-white py-2 pl-10 pr-10 text-sm text-basel-ink placeholder:text-stone-400 focus:border-basel-ink focus:outline-none"
				/>
				{#if searchQuery}
					<button
						type="button"
						onclick={() => {
							searchQuery = '';
							void refreshEntries('', activeTypeFilter, false);
						}}
						aria-label="Suche leeren"
						class="absolute right-1.5 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-stone-400 hover:bg-surface-subtle hover:text-basel-ink cursor-pointer"
					>
						×
					</button>
				{/if}
			</div>
		</div>

		<!-- Entries List -->
		<div class="space-y-3 transition-opacity {loadingEntries ? 'opacity-50' : 'opacity-100'}">
			{#each entries as entry (entry.id)}
				<GlossaryCard
					{entry}
					voted={votedIds[entry.id]}
					flagged={flaggedIds[entry.id]}
					onVote={handleVote}
					onFlag={handleFlag}
					onTryTranslate={(e) => loadIntoTranslator(e.de)}
					onAddVariant={(e) => openVariantSheet(e)}
					onCorrect={(e) => openCorrectionSheet(e)}
				/>
			{:else}
				<div class="rounded-2xl border border-dashed border-stone-300 bg-white p-8 text-center">
					<p class="text-sm font-medium text-stone-600">Kein Treffer für «{searchQuery}».</p>
					<button
						type="button"
						onclick={() => openNewEntrySheet(searchQuery)}
						class="mt-3 inline-flex min-h-10 items-center rounded-xl bg-basel-ink px-4 text-xs font-semibold text-white hover:bg-stone-800 transition cursor-pointer"
					>
						+ Als neuen Eintrag vorschlagen
					</button>
				</div>
			{/each}
		</div>

		<!-- Pagination: Load More -->
		{#if hasMore}
			<div class="mt-6 flex justify-center">
				<button
					type="button"
					disabled={loadingMore}
					onclick={() => void refreshEntries(searchQuery, activeTypeFilter, true)}
					class="inline-flex min-h-11 items-center gap-2 rounded-xl border border-hairline bg-white px-5 text-sm font-semibold text-basel-ink shadow-2xs transition hover:bg-surface-subtle disabled:opacity-50 cursor-pointer"
				>
					{loadingMore ? 'Lade…' : 'Mehr anzeigen'}
				</button>
			</div>
		{/if}
	</div>
</section>

<!-- Unified Contribute / Correction / Variant Sheet -->
<ContributeSheet
	bind:open={sheetOpen}
	context={sheetContext}
	onEntryCreated={(entry, pending) => {
		if (!pending) {
			entriesOverride = [entry as Entry, ...entries];
			if (countsOverride || data.counts) {
				const c = countsOverride ?? data.counts;
				countsOverride = {
					...c,
					total: c.total + 1,
					phrases: entry.entryType === 'phrase' ? c.phrases + 1 : c.phrases,
					words: entry.entryType === 'word' ? c.words + 1 : c.words,
					idioms: entry.entryType === 'idiom' ? c.idioms + 1 : c.idioms
				};
			}
		}
	}}
	onSaved={(msg) => showToast(msg)}
/>

<!-- Floating Toast Notification -->
{#if toastMessage}
	<div
		role="status"
		aria-live="polite"
		class="animate-fade-up fixed bottom-20 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full bg-basel-ink px-4 py-2.5 text-xs font-semibold text-white shadow-lg sm:bottom-6"
	>
		<span class="h-2 w-2 rounded-full bg-emerald-400"></span>
		<span>{toastMessage}</span>
	</div>
{/if}
