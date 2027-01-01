<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import type { PageData } from './$types';
	import { LocalBrowserTranslator, type LocalEngineState } from '$lib/browser/localEngine';
	import { pwa } from '$lib/browser/pwa.svelte';
	import {
		getUniqueVariants,
		translateOffline,
		type DialectStyle,
		type GlossaryLikeEntry,
		type TranslationDirection
	} from '$lib/shared/offlineTranslator';
	import { TranslationSession, requestKey, type RequestInput } from '$lib/shared/requests';
	import { profileNote } from '$lib/shared/profiles';
	import { reviewLabel, reviewOf } from '$lib/shared/lexicon';
	import { assess, reviewedForm } from '$lib/shared/quality';
	import {
		savedDictionary,
		loadDictionary,
		localSearch,
		sendVote,
		voteKey,
		type Snapshot
	} from '$lib/browser/dictionary';
	import { analyzeBaselLinguistics } from '$lib/shared/baselLinguistics';
	import { computeLiveTranslatePlan, detectDirectionHint, type DirectionHint } from '$lib/shared/liveTranslate';
	import ContributeSheet, { type SheetContext } from '$lib/components/ContributeSheet.svelte';
	import GlossaryCard from '$lib/components/GlossaryCard.svelte';
	import WordInspector from '$lib/components/WordInspector.svelte';

	let { data }: { data: PageData } = $props();

	type Engine = 'server' | 'browser';
	type Entry = GlossaryLikeEntry;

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
		modelVersion?: string;
		matchedEntryId?: number;
		matchedEntry?: Entry;
		suggestion?: string;
		alternatives?: string[];
		directionHint?: DirectionHint;
		matchedGlossary?: Entry[];
	}

	const RECENT_STORAGE_KEY = 'bebbisch:recent:v2';
	const VOTES_STORAGE_KEY = 'bebbisch:votes:v1';

	// Translator state — EMPTY by default for instant direct typing!
	let direction = $state<Direction>('de-to-bs');
	type Direction = TranslationDirection;
	let style = $state<DialectStyle>('modern');
	let engine = $state<Engine>('server');
	let inputText = $state('');
	let translating = $state(false);
	let needsSend = $state(false);
	const consentNotice = 'Mit «Übersetzen» sendest du diesen Text an den Server.';
	let errorMessage = $state('');
	let result = $state<TranslationView | null>(null);
	let selectedVariant = $state<string | null>(null);
	let inspectedWord = $state<GlossaryLikeEntry | null>(null);
	let copied = $state(false);
	let confirming = $state(false);
	let showBetaInfo = $state(false);

	// Voice input (Web Speech API)
	let supportsSpeech = $state(false);
	let listening = $state(false);
	let speechRecognition: { start: () => void; stop: () => void } | null = null;

	// Input DOM ref for desktop autofocus & clear refocus
	let inputEl: HTMLTextAreaElement | null = null;

	// Debounce & abort controllers
	let translateTimer: ReturnType<typeof setTimeout> | null = null;
	let searchTimer: ReturnType<typeof setTimeout> | null = null;
	let searchAbort: AbortController | null = null;

	// Recent translations (local, works offline)
	let recentInputs = $state<RequestInput[]>([]);

	// Browser WebGPU/WASM worker state
	let localEngine: LocalBrowserTranslator | null = null;
	let localState = $state<LocalEngineState>('idle');
	let localDevice = $state<'webgpu' | 'wasm' | undefined>(undefined);
	let localProgress = $state<number | undefined>(undefined);
	let localStatusMessage = $state('');

	// Dictionary / Glossary state
	let entriesOverride = $state<Entry[] | null>(null);
	let countsOverride = $state<PageData['counts'] | null>(null);
	let hasMoreOverride = $state<boolean | null>(null);
	const entries = $derived(entriesOverride ?? data.entries);
	const counts = $derived(countsOverride ?? data.counts);
	const hasMore = $derived(hasMoreOverride ?? data.hasMore);
	let searchQuery = $state('');
	let activeTypeFilter = $state<'all' | 'phrase' | 'lexicon'>('all');
	let loadingEntries = $state(false);
	let loadingMore = $state(false);
	let votes = $state<Record<string, 'up' | 'down'>>({});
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

	// Clickable variant pills (deduplicated, allowing smooth swap back to primary too!)
	const activeVariants = $derived.by(() => {
		if (!result || direction === 'bs-to-de') return [];
		const rawList =
			style === 'traditional' ? (result.variants?.traditional ?? []) : (result.variants?.modern ?? []);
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

	function saveRecent(p: RequestInput) {
		if (!p.text || p.text.length > 80 || (p.direction === 'de-to-bs' && quickExamples.includes(p.text))) return;
		recentInputs = [p, ...recentInputs.filter((r) => requestKey(r) !== requestKey(p))].slice(0, 5);
		try {
			localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(recentInputs));
		} catch {
			showToast('Der Verlauf bleibt nur bis zum Neuladen erhalten.');
		}
	}
	onMount(() => {
		try {
			localStorage.removeItem('bebbisch:glossary-cache:v1');
			localStorage.removeItem('bebbisch:recent:v1');
			const history = JSON.parse(localStorage.getItem(RECENT_STORAGE_KEY) ?? '[]');
			if (Array.isArray(history))
				recentInputs = history
					.filter((r) => typeof r?.text === 'string' && ['server', 'browser'].includes(r.engine))
					.slice(0, 5);
			const savedVotes = JSON.parse(localStorage.getItem(VOTES_STORAGE_KEY) ?? '{}');
			if (savedVotes && typeof savedVotes === 'object' && !Array.isArray(savedVotes)) {
				const cleanVotes: Record<string, 'up' | 'down'> = {};
				for (const [k, v] of Object.entries(savedVotes).slice(-300)) {
					if (v === 'up' || v === 'down') cleanVotes[k] = v;
				}
				votes = cleanVotes;
			}
		} catch {}
		snapshot = savedDictionary();
		if (!navigator.onLine) {
			engine = 'browser';
			void refreshEntries();
		}
		void syncDictionary();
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
				if (engine === 'server' && transcript && listening) {
					cancel(true);
					inputText = transcript.slice(0, 2000);
					void runTranslate();
				}
			};
			rec.onend = () => {
				listening = false;
			};
			rec.onerror = () => {
				showToast('Diktat fehlgeschlagen. Bitte Mikrofonfreigabe prüfen.');
				listening = false;
			};
			speechRecognition = rec;
		}

		localEngine = new LocalBrowserTranslator({
			modelId: data.browserModelId,
			revision: data.browserRevision,
			arch: data.browserModelArch,
			onStatus: (info) => {
				const ready = localState !== 'ready' && info.state === 'ready';
				localState = info.state;
				if (info.state === 'error' && translating) cancel(true);
				if (ready && engine === 'browser' && inputText.trim().length >= 2) void runTranslate(true);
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
		window.addEventListener('online', onNetwork);
		window.addEventListener('offline', onNetwork);
		window.addEventListener('bebbisch:open-contribute', handleOpenContribute);

		if (new URLSearchParams(window.location.search).get('contribute') === '1') {
			openNewEntrySheet();
		}

		return () => {
			window.removeEventListener('online', onNetwork);
			window.removeEventListener('offline', onNetwork);
			window.removeEventListener('bebbisch:open-contribute', handleOpenContribute);
		};
	});

	onDestroy(() => {
		if (translateTimer) clearTimeout(translateTimer);
		if (searchTimer) clearTimeout(searchTimer);
		if (toastTimer) clearTimeout(toastTimer);
		session.invalidate();
		dictionaryAbort?.abort();
		if (listening) speechRecognition?.stop();
		searchAbort?.abort();
		localEngine?.destroy();
	});

	const session = new TranslationSession<TranslationView>();
	const params = (): RequestInput => ({ text: inputText.trim(), direction, style, engine });
	const opposite = $derived(style === 'modern' ? 'traditional' : 'modern');
	const form = $derived(
		result?.matchedEntry
			? reviewedForm(result.matchedEntry, { text: inputText, direction, style }, displayedTranslation)
			: null
	);
	const voted = $derived(
		form && result?.matchedEntry ? votes[voteKey(result.matchedEntry.id, form.style, form.value)] : null
	);
	let snapshot = $state.raw<Snapshot | undefined>();
	let temporary = $state(false);
	let dictionaryAbort: AbortController | undefined;
	const onNetwork = () => {
		if (navigator.onLine) void syncDictionary();
		else if (engine === 'server') changeEngine('browser');
	};
	let compare = $state<TranslationView | null>(null);
	const pool: Entry[] = $derived(snapshot?.entries ?? data.entries);
	const offlineState = $derived(engine === 'browser' || !pwa.isOnline);
	async function syncDictionary() {
		dictionaryAbort?.abort();
		const controller = (dictionaryAbort = new AbortController());
		try {
			const next = await loadDictionary(controller.signal);
			if (controller.signal.aborted) return;
			temporary = next.temporary;
			const changed = snapshot?.version !== next.version;
			snapshot = next;
			if (engine === 'browser' && changed) {
				void refreshEntries();
				if (!translating && inputText.trim().length >= 2) void runTranslate(true);
			}
		} catch {
			if (!controller.signal.aborted) temporary = true;
		}
	}
	function cancel(clear = false) {
		if (translateTimer) clearTimeout(translateTimer);
		session.invalidate(clear);
		localEngine?.cancel();
		translating = false;
		result = null;
		selectedVariant = null;
		inspectedWord = null;
		copied = false;
		errorMessage = '';
		if (clear) compare = null;
	}
	function scheduleLiveTranslate(event: Event) {
		inputText = (event.currentTarget as HTMLTextAreaElement).value;
		cancel(true);
		if (!inputText.trim()) needsSend = false;
		if (needsSend) {
			errorMessage = consentNotice;
			return;
		}
		const plan = computeLiveTranslatePlan({
			rawText: inputText,
			lastTranslatedKey: '',
			currentKey: requestKey(params()),
			inputType: (event as InputEvent).inputType
		});
		if (plan.shouldTranslate) {
			translating = true;
			translateTimer = setTimeout(() => void runTranslate(), plan.delayMs);
		}
	}
	function clearInput() {
		needsSend = false;
		inputText = '';
		cancel(true);
		inputEl?.focus();
	}
	function toggleVoiceInput() {
		if (engine === 'browser') return;
		try {
			if (listening) speechRecognition?.stop();
			else {
				speechRecognition?.start();
				listening = true;
			}
		} catch {
			listening = false;
			showToast('Diktat nicht verfügbar. Bitte Mikrofonfreigabe prüfen.');
		}
	}
	function changeEngine(next: Engine) {
		if (engine === next) return;
		if (listening) speechRecognition?.stop();
		listening = false;
		cancel(true);
		engine = next;
		if (searchTimer) clearTimeout(searchTimer);
		searchQuery = '';
		void refreshEntries();
		needsSend = engine === 'server' && !!inputText.trim();
		if (needsSend) errorMessage = consentNotice;
		else if (inputText.trim().length >= 2) void runTranslate();
	}
	function swapDirection(next?: Direction) {
		const value = next ? inputText : displayedTranslation || inputText;
		direction = next ?? (direction === 'de-to-bs' ? 'bs-to-de' : 'de-to-bs');
		if (needsSend) {
			errorMessage = consentNotice;
			return;
		}
		load(value, direction);
	}
	function load(text: string, dir: Direction = 'de-to-bs', st: DialectStyle = style, mode: Engine = engine) {
		cancel(true);
		inputText = text;
		direction = dir;
		style = st;
		if (engine !== mode) changeEngine(mode);
		needsSend = false;
		if (text.trim()) void runTranslate();
		inputEl?.focus();
	}
	function switchStyle(next: DialectStyle) {
		if (next === style) return;
		compare = result;
		style = next;
		cancel();
		if (needsSend) {
			errorMessage = consentNotice;
			return;
		}
		if (inputText.trim().length >= 2) void runTranslate();
	}
	async function runTranslate(clear = false) {
		needsSend = false;
		cancel(clear);
		const p = params();
		if (!p.text) return;
		const req = session.begin(p);
		translating = true;
		try {
			let view = req.cached;
			if (!view && p.engine === 'browser') {
				const offline = translateOffline(p.text, p.direction, p.style, pool);
				const terms = offline.matchedGlossary;
				if (offline.matchedEntry || !localEngine || localState !== 'ready') {
					view = { ...offline, ...assess(p, offline.translation, terms, [], offline.matchedEntry) };
				} else {
					const local = await localEngine.translate({
						...p,
						glossary: terms.map((e) => ({ de: e.de, bsModern: e.bsModern, bsTraditional: e.bsTraditional }))
					});
					if (req.signal.aborted) return;
					const checked = assess(p, local.translation, terms, local.warnings);
					view = {
						...checked,
						retried: local.retried,
						source: 'browser-' + local.device,
						modelName: local.modelId,
						modelVersion: local.modelId + (data.browserRevision ? '@' + data.browserRevision : ''),
						grammarNotes: analyzeBaselLinguistics({
							sourceText: p.text,
							targetText: checked.translation,
							...p,
							matchedGlossary: checked.matchedGlossary
						}).grammarNote
					};
				}
				if (!view.matchedEntry)
					view.directionHint = detectDirectionHint(p.text, p.direction, p.style, terms) ?? undefined;
			}
			if (!view) {
				const response = await fetch('/api/translate', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify(p),
					signal: req.signal
				});
				if (!response.ok) throw new Error('Übersetzung fehlgeschlagen. Bitte erneut versuchen.');
				view = (await response.json()) as TranslationView;
			}
			if (!req.commit(params(), view)) return;
			result = view;
			saveRecent(p);
		} catch {
			if (!req.signal.aborted)
				errorMessage = 'Übersetzung fehlgeschlagen. Bitte erneut versuchen oder lokal nachschlagen.';
		} finally {
			if (!req.signal.aborted) translating = false;
		}
	}
	async function copyTranslation() {
		const value = displayedTranslation;
		try {
			await navigator.clipboard.writeText(value);
			if (displayedTranslation === value) copied = true;
		} catch {
			showToast('Kopieren nicht möglich. Bitte Text markieren und kopieren.');
		}
	}
	function openCorrectionSheet(entry?: GlossaryLikeEntry | null, fromResult = false) {
		sheetContext = {
			mode: 'correction',
			entry,
			style: fromResult ? (form?.style ?? style) : style,
			direction: fromResult ? direction : 'de-to-bs',
			sourceText: fromResult ? inputText.trim() : entry?.de,
			currentTranslation: fromResult ? displayedTranslation : undefined,
			modelVersion: fromResult ? (result?.modelVersion ?? result?.modelName) : undefined
		};
		sheetOpen = true;
	}
	function openVariantSheet(entry: GlossaryLikeEntry) {
		sheetContext = { mode: 'variant', entry, style, sourceText: entry.de };
		sheetOpen = true;
	}
	function openNewEntrySheet(prefillDe = '', propose = false) {
		sheetContext = {
			mode: 'entry',
			prefillDe,
			style,
			...(propose
				? {
						direction,
						sourceText: inputText.trim(),
						currentTranslation: displayedTranslation,
						modelVersion: result?.modelVersion ?? result?.modelName
					}
				: {})
		};
		sheetOpen = true;
	}
	async function handleVote(id: number, s: DialectStyle, value: string, vote: 'up' | 'down') {
		if (confirming) return;
		confirming = true;
		try {
			const updated = await sendVote(id, s, value, vote);
			votes[voteKey(id, s, value)] = vote;
			try {
				localStorage.setItem(VOTES_STORAGE_KEY, JSON.stringify(votes));
			} catch {}
			entriesOverride = entries.map((e) => (e.id === id ? updated : e));
			if (result?.matchedEntry?.id === id) result.matchedEntry = updated;
			if (!translating) session.invalidate(true);
			compare = null;
			void syncDictionary();
			showToast('Deine Stimme ist gespeichert.');
		} catch (err) {
			showToast(
				err instanceof Error && !(err instanceof TypeError)
					? err.message
					: 'Abstimmung fehlgeschlagen. Bitte Verbindung prüfen und erneut versuchen.'
			);
		} finally {
			confirming = false;
		}
	}
	function scheduleSearch() {
		searchAbort?.abort();
		if (searchTimer) clearTimeout(searchTimer);
		searchTimer = setTimeout(() => void refreshEntries(), 180);
	}
	async function refreshEntries(query = searchQuery, type = activeTypeFilter, append = false) {
		searchAbort?.abort();
		const controller = (searchAbort = new AbortController());
		loadingMore = append;
		loadingEntries = !append;
		const limit = (append ? entries.length : 0) + 40;
		try {
			if (engine === 'browser' || !pwa.isOnline) {
				const rows = localSearch(pool, query, type);
				entriesOverride = rows.slice(0, limit);
				hasMoreOverride = rows.length > limit;
				return;
			}
			const args = new URLSearchParams({ q: query.trim(), type, limit: '40', offset: String(limit - 40) });
			const res = await fetch('/api/entries?' + args, { signal: controller.signal });
			if (!res.ok) throw Error();
			const payload = await res.json();
			if (controller.signal.aborted) return;
			entriesOverride = append ? [...entries, ...payload.entries] : payload.entries;
			countsOverride = payload.counts;
			hasMoreOverride = payload.hasMore;
		} catch {
			if (!controller.signal.aborted) showToast('Suche fehlgeschlagen. Bitte erneut versuchen.');
		} finally {
			if (!controller.signal.aborted) {
				loadingEntries = false;
				loadingMore = false;
			}
		}
	}
	async function handleFlag(id: number) {
		try {
			const res = await fetch('/api/entries/' + id + '/flag', { method: 'POST' });
			if (!res.ok) throw Error();
			flaggedIds[id] = true;
			if ((await res.json()).hidden) {
				entriesOverride = entries.filter((e) => e.id !== id);
				if (result?.matchedEntryId === id) cancel(true);
			}
			void syncDictionary();
			showToast('Eintrag gemeldet. Die Redaktion prüft ihn.');
		} catch {
			showToast('Meldung fehlgeschlagen. Bitte erneut versuchen.');
		}
	}
	const sourceLabels: Record<string, string> = {
		'community-exact': 'Wörterbuch',
		'offline-exact': 'Lokales Wörterbuch',
		'server-local-onnx': 'Bebbisch-KI · Server',
		'server-llm': 'Externe KI',
		'offline-glossary': 'Lokale Regeln',
		'glossary-fallback': 'Wörterbuch und Regeln',
		'browser-wasm': 'KI auf diesem Gerät',
		'browser-webgpu': 'KI auf diesem Gerät'
	};
</script>

<section id="uebersetzer" class="mx-auto max-w-5xl px-4 pt-5 pb-9 sm:px-6">
	<div class="mb-4 flex items-center justify-between gap-2">
		<h1 class="text-lg font-extrabold tracking-tight sm:text-2xl">Baseldeutsch übersetzen</h1>
		<button
			type="button"
			class="chip !min-h-8 !px-3 !text-xs"
			aria-expanded={showBetaInfo}
			onclick={() => (showBetaInfo = !showBetaInfo)}
		>
			{showBetaInfo ? 'Lernhilfe schliessen' : 'Lernhilfe'}
		</button>
	</div>
	{#if showBetaInfo}
		<div
			class="animate-fade-up mb-4 grid gap-4 rounded-2xl border border-hairline bg-white p-5 text-sm leading-relaxed text-stone-700 shadow-2xs sm:grid-cols-2"
		>
			<div>
				<h2 class="mb-1 font-bold text-basel-ink">Wie entstehen die Varianten?</h2>
				Modern und Traditionell sind Schreibprofile, etwa «Chind» und «Kind». Belegt sind auch Mischformen. Ein
				Stilwechsel übersetzt das Original direkt. Alternativen im Wörterbuch sind einzeln gekennzeichnet.
			</div>
			<div>
				<h2 class="mb-1 font-bold text-basel-ink">Was wird gespeichert?</h2>
				Bis zu fünf kurze Eingaben bleiben mit Richtung, Stil und Modus auf diesem Gerät. Eine Stimme bewertet
				nur die gewählte Form. Vorschläge können nach Prüfung in das öffentliche Wörterbuch und in künftige
				Modelle einfliessen.
				<a class="font-medium text-basel-ink underline" href="/datenschutz">Datenschutz</a>
			</div>
		</div>
	{/if}
	<div class="overflow-hidden rounded-3xl border border-hairline bg-white shadow-sm">
		<div
			class="flex flex-col gap-2.5 border-b border-hairline p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4"
		>
			<div class="flex items-center gap-2 text-sm font-bold text-basel-ink">
				<span>{direction === 'de-to-bs' ? 'Hochdeutsch' : 'Baseldeutsch'}</span>
				<button
					type="button"
					class="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-hairline bg-paper text-base font-semibold text-basel-ink transition hover:bg-surface-subtle"
					aria-label="Richtung tauschen"
					title="Richtung tauschen"
					onclick={() => swapDirection()}
				>
					⇄
				</button>
				<span>{direction === 'de-to-bs' ? 'Baseldeutsch' : 'Hochdeutsch'}</span>
			</div>
			<div class="flex flex-wrap items-center gap-1.5">
				{#if direction === 'de-to-bs'}
					<div class="toggle" role="group" aria-label="Schreibprofil">
						<button type="button" aria-pressed={style === 'modern'} onclick={() => switchStyle('modern')}>
							Modern
						</button>
						<button
							type="button"
							aria-pressed={style === 'traditional'}
							onclick={() => switchStyle('traditional')}
						>
							Traditionell
						</button>
					</div>
				{/if}
				<div class="toggle" role="group" aria-label="Betriebsart">
					<button type="button" aria-pressed={engine === 'server'} onclick={() => changeEngine('server')}>
						Online
					</button>
					<button type="button" aria-pressed={engine === 'browser'} onclick={() => changeEngine('browser')}>
						Lokal
					</button>
				</div>
			</div>
		</div>
		{#if engine === 'browser'}
			<div
				class="flex flex-wrap items-center justify-between gap-3 border-b border-hairline bg-paper px-4 py-3 text-sm text-stone-700"
			>
				<div class="min-w-0 flex-1">
					<div class="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
						<strong class="text-basel-ink">
							{localState === 'ready'
								? 'Modell bereit · ' + (localDevice === 'webgpu' ? 'Grafikchip' : 'Prozessor')
								: localState === 'loading'
									? 'Modell wird geladen'
									: localState === 'error'
										? 'Download fehlgeschlagen'
										: 'Lokales Modell noch nicht geladen'}
						</strong>
						{#if localState !== 'ready'}
							<span class="text-xs text-stone-600">
								· {!data.browserModelId || data.browserModelId.includes('bebbisch-mt-v2')
									? 'ca. 549 MB'
									: 'grosser Download'}
							</span>
						{/if}
					</div>
					<p class="mt-0.5 text-xs text-stone-600" title={snapshot?.version}>
						{snapshot
							? pool.length + ' Einträge lokal · Stand ' + new Date(snapshot.date).toLocaleString('de-CH')
							: 'Lokaler Ausschnitt · ' + pool.length + ' Einträge'}{temporary
							? ' · Speicherung eingeschränkt'
							: ''}
					</p>
					{#if localState === 'loading'}
						<div class="mt-2 space-y-1">
							<div class="h-1.5 w-full overflow-hidden rounded-full bg-stone-200">
								<div
									class="h-full rounded-full bg-basel-red transition-all duration-200"
									style="width: {Math.max(4, Math.min(100, localProgress ?? 8))}%"
								></div>
							</div>
							{#if localStatusMessage}
								<p class="truncate text-xs text-stone-600">{localStatusMessage}</p>
							{/if}
						</div>
					{/if}
				</div>
				{#if localState === 'loading'}
					<button
						type="button"
						class="chip !min-h-8 !px-3 !text-xs"
						onclick={() => {
							localEngine?.destroy();
							localState = 'idle';
							localProgress = undefined;
							localStatusMessage = '';
							cancel(true);
						}}
					>
						Abbrechen
					</button>
				{:else if localState !== 'ready'}
					<button
						type="button"
						class="chip !min-h-8 !px-3 !text-xs"
						onclick={() => {
							localState = 'loading';
							localEngine?.preload();
						}}
					>
						{localState === 'error' ? 'Erneut versuchen' : 'KI-Modell laden'}
					</button>
				{/if}
			</div>
		{:else if data.externalApi}
			<p class="border-b border-hairline bg-paper/60 px-4 py-2 text-xs text-stone-600">
				Freie Texte werden zur Übersetzung an eine externe KI übermittelt.
			</p>
		{/if}
		<div class="grid divide-y divide-hairline md:grid-cols-2 md:divide-x md:divide-y-0">
			<div class="flex min-w-0 flex-col p-4 sm:p-5">
				<div class="mb-2 flex min-h-7 items-center justify-between text-xs font-semibold uppercase tracking-wider text-stone-500">
					<label for="source">
						{direction === 'de-to-bs' ? 'Hochdeutsch' : 'Baseldütsch / Baseldytsch'}
					</label>
					{#if inputText}
						<button
							type="button"
							class="inline-flex h-7 w-7 items-center justify-center rounded-lg text-lg font-normal text-stone-500 transition hover:bg-surface-subtle hover:text-basel-ink"
							onclick={clearInput}
							aria-label="Text leeren"
						>
							×
						</button>
					{/if}
				</div>
				<textarea
					id="source"
					class="min-h-24 w-full grow resize-y bg-transparent text-lg leading-relaxed text-basel-ink sm:text-xl md:min-h-48"
					bind:this={inputEl}
					value={inputText}
					oninput={scheduleLiveTranslate}
					maxlength="2000"
					placeholder={direction === 'de-to-bs' ? 'Text eingeben …' : 'Schryyb ebbis …'}
					onkeydown={(e) => {
						if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
							e.preventDefault();
							void runTranslate();
						}
					}}
				></textarea>
				<div class="mt-3 flex flex-wrap items-center gap-2 pt-1">
					<span class="mr-auto text-xs text-stone-500 tabular-nums">{inputText.length}/2000</span>
					{#if supportsSpeech && engine === 'server'}
						<button
							type="button"
							class="chip !min-h-9 !px-3 !text-xs"
							aria-pressed={listening}
							title="Diktat (kann Audio an Browser-Dienst senden)"
							onclick={toggleVoiceInput}
						>
							{listening ? '● Stopp' : 'Diktat'}
						</button>
					{/if}
					{#if translating}
						<button type="button" class="chip !min-h-9 !px-3 !text-xs" onclick={() => cancel(true)}>
							Abbrechen
						</button>
					{/if}
					<button
						type="button"
						disabled={!inputText.trim() || translating}
						class="action !min-h-9 px-4 !text-xs sm:!text-sm"
						onclick={() => runTranslate()}
					>
						{translating ? 'Übersetze …' : 'Übersetzen'}
					</button>
				</div>
			</div>
			<div class="flex min-w-0 flex-col bg-paper/70 p-4 sm:p-5" aria-busy={translating}>
				<div class="flex min-h-7 items-center justify-between gap-2">
					<h2 class="text-xs font-semibold uppercase tracking-wider text-stone-600">
						{direction === 'bs-to-de'
							? 'Schweizer Standarddeutsch'
							: style === 'modern'
								? 'Baseldütsch · Modern'
								: 'Baseldytsch · Traditionell'}
					</h2>
					{#if result}
						<button type="button" class="chip !min-h-8 !px-3 !py-1 !text-xs" onclick={copyTranslation}>
							{copied ? 'Kopiert ✓' : 'Kopieren'}
						</button>
					{/if}
				</div>
				<div aria-live="polite" class="grow">
					{#if result}
						<p
							class="mt-2.5 text-lg leading-relaxed font-semibold text-basel-ink whitespace-pre-wrap sm:text-xl [overflow-wrap:anywhere]"
							translate="no"
						>
							{displayedTranslation}
						</p>
					{:else}
						<p class="mt-3 text-base text-stone-500">
							{errorMessage ||
								(translating
									? 'Wird übersetzt …'
									: inputText.trim()
										? 'Auf «Übersetzen» tippen.'
										: 'Hier erscheint deine Übersetzung.')}
						</p>
					{/if}
				</div>
				{#if result}
					<div class="mt-4 flex flex-wrap items-center gap-2 text-xs text-stone-600">
						<span
							class="rounded-full px-2.5 py-0.5 font-semibold {form?.review === 'editorial'
								? 'bg-emerald-50 text-emerald-800 border border-emerald-200/70'
								: form?.review === 'community'
									? 'bg-sky-50 text-sky-900 border border-sky-200/70'
									: 'bg-stone-200/70 text-stone-700'}"
						>
							{form ? reviewLabel[form.review] : 'KI- / Regelvorschlag'}
						</span>
						<span>
							{sourceLabels[result.source] ?? result.source}{result.matchedEntry
								? ' · ' + result.matchedEntry.sourceName
								: ''}
						</span>
					</div>
					{#if result.qualityWarnings?.length}
						<div
							role="status"
							class="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950"
						>
							<strong class="font-semibold">Bitte kurz prüfen:</strong>
							{#each result.qualityWarnings as warning}<p class="mt-0.5">{warning}</p>{/each}
						</div>
					{/if}
					{#if direction === 'de-to-bs' && profileNote(displayedTranslation, style)}
						<p class="mt-2 text-xs text-stone-600">
							{profileNote(displayedTranslation, style)}
						</p>
					{/if}
					{#if result.alternatives?.length}
						<p class="mt-2 text-xs text-stone-600">
							Überregional auch: <strong class="font-medium text-basel-ink">{result.alternatives.join(' · ')}</strong>
						</p>
					{/if}
					{#if result.suggestion}
						<button
							type="button"
							class="chip mt-3 !max-w-full !shrink !text-xs [overflow-wrap:anywhere]"
							onclick={() => load(result!.suggestion!, direction)}
						>
							Meinst du «{result.suggestion}»?
						</button>
					{/if}
					{#if result.directionHint}
						<button
							type="button"
							class="chip mt-3 !text-xs"
							onclick={() => swapDirection(result?.directionHint?.suggestedDirection)}
						>
							Andere Richtung ausprobieren ⇄
						</button>
					{/if}
					{#if activeVariants.length}
						<div class="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-stone-600">
							<span class="font-medium">Varianten:</span>
							{#each activeVariants as v}
								<button
									type="button"
									class="chip !min-h-7 !max-w-full !shrink !px-2.5 !py-1 !text-xs [overflow-wrap:anywhere]"
									onclick={() => {
										selectedVariant = v === result?.translation ? null : v;
										copied = false;
									}}
								>
									{v}
								</button>
							{/each}
						</div>
					{/if}
					{#if direction === 'de-to-bs'}
						{@const alternate =
							compare?.translation || (result.matchedEntry ? result.otherStyleTranslation : undefined)}
						<div class="mt-3.5 flex flex-wrap items-center gap-2 border-y border-hairline py-2.5 text-xs">
							<span class="font-semibold {opposite === 'traditional' ? 'text-basel-red' : 'text-stone-700'}">
								{opposite === 'modern' ? 'Modern:' : 'Traditionell:'}
							</span>
							{#if alternate}
								<span class="min-w-0 font-medium text-basel-ink [overflow-wrap:anywhere]">{alternate}</span>
							{/if}
							<button
								type="button"
								class="chip ml-auto !min-h-7 !px-2.5 !py-1 !text-xs"
								onclick={() => switchStyle(opposite)}
							>
								{alternate ? 'Wechseln' : 'Vergleichen'}
							</button>
						</div>
					{/if}
					<div class="mt-3 flex flex-wrap gap-2">
						{#if result.matchedEntry && form}
							<button
								type="button"
								class="chip !min-h-8 !px-3 !text-xs"
								disabled={!pwa.isOnline || !!voted || confirming || !!result.qualityWarnings?.length}
								onclick={() => handleVote(result!.matchedEntry!.id, form!.style, form!.value, 'up')}
							>
								{voted ? 'Zugestimmt ✓' : 'Stimmt'}
							</button>
						{:else}
							<button
								type="button"
								class="chip !min-h-8 !px-3 !text-xs"
								disabled={!!result.qualityWarnings?.length}
								onclick={() => openNewEntrySheet('', true)}
							>
								+ Ins Wörterbuch vorschlagen
							</button>
						{/if}
						<button
							type="button"
							class="chip !min-h-8 !px-3 !text-xs"
							onclick={() => openCorrectionSheet(result?.matchedEntry, true)}
						>
							Korrigieren
						</button>
					</div>
					{#if result.matchedGlossary?.length}
						<div class="mt-3.5 flex flex-wrap items-center gap-1.5 text-xs text-stone-600">
							<span class="font-medium">Wörter im Satz:</span>
							{#each result.matchedGlossary as word}
								<button
									type="button"
									class="chip !min-h-7 !px-2.5 !py-1 !text-xs"
									aria-pressed={word.id === inspectedWord?.id}
									onclick={() => (inspectedWord = inspectedWord?.id === word.id ? null : word)}
								>
									{word.matchedForm || word.de}
								</button>
							{/each}
						</div>
						{#if inspectedWord}
							<WordInspector
								entry={inspectedWord}
								isModerator={data.isModerator}
								onClose={() => (inspectedWord = null)}
								onAddVariant={openVariantSheet}
								onCorrect={openCorrectionSheet}
								onUseWord={load}
							/>
						{/if}
					{/if}
					{#if result.grammarNotes}
						<p class="mt-3 text-xs leading-relaxed text-stone-600">
							{result.grammarNotes}
						</p>
					{/if}
				{/if}
			</div>
		</div>
	</div>

	<div class="mt-3.5 flex items-center gap-2 text-xs font-medium text-stone-600">
		<span class="shrink-0">Beispiele:</span>
		<div class="no-scrollbar flex items-center gap-2 overflow-x-auto py-0.5 whitespace-nowrap">
			{#each quickExamples as example}
				<button type="button" class="chip !min-h-8 !px-3 !py-1 !text-xs" onclick={() => load(example)}>
					{example}
				</button>
			{/each}
		</div>
	</div>

	{#if recentInputs.length}
		<div class="mt-2 flex items-center gap-2 text-xs font-medium text-stone-600">
			<span class="shrink-0">Zuletzt:</span>
			<div class="no-scrollbar flex items-center gap-2 overflow-x-auto py-0.5 whitespace-nowrap">
				{#each recentInputs as item}
					<button
						type="button"
						class="chip !min-h-8 !px-3 !py-1 !text-xs"
						onclick={() => load(item.text, item.direction, item.style, item.engine)}
					>
						{item.text}
						<span class="font-normal text-stone-500">
							· {item.direction === 'de-to-bs'
								? item.style === 'modern'
									? 'Modern'
									: 'Trad.'
								: 'DE'}
						</span>
					</button>
				{/each}
				<button
					type="button"
					class="shrink-0 px-1 text-stone-500 underline hover:text-basel-ink"
					onclick={() => {
						recentInputs = [];
						try {
							localStorage.removeItem(RECENT_STORAGE_KEY);
						} catch {
							showToast('Verlauf konnte nicht gelöscht werden.');
						}
					}}
				>
					leeren
				</button>
			</div>
		</div>
	{/if}
</section>

<!-- Dictionary / Wörterbuch Section -->
<section id="woerterbuch" class="border-t border-hairline bg-white/75 py-10 sm:py-12">
	<div class="mx-auto max-w-5xl px-4 sm:px-6">
		<!-- Section Header -->
		<div class="mb-5 flex items-center justify-between gap-3">
			<div class="flex items-baseline gap-2.5">
				<h2 class="text-xl font-extrabold tracking-tight text-basel-ink sm:text-2xl">Wörterbuch</h2>
				<span class="rounded-full bg-paper px-2.5 py-0.5 text-xs font-semibold text-stone-600 tabular-nums">
					{counts.total}
				</span>
			</div>

			<button
				type="button"
				onclick={() => openNewEntrySheet()}
				class="inline-flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-basel-ink px-4 text-xs font-semibold text-white shadow-2xs transition hover:bg-stone-800 cursor-pointer sm:min-h-10 sm:text-sm"
			>
				<span>+ Beitragen</span>
			</button>
		</div>

		{#if offlineState}
			<p class="mb-3 text-xs text-stone-600">
				{snapshot
					? 'Lokaler Stand vom ' + new Date(snapshot.date).toLocaleString('de-CH')
					: 'Im lokalen Ausschnitt sind ' + pool.length + ' Einträge verfügbar.'}
			</p>
		{/if}

		<!-- Filter Pills & Search -->
		<div class="mb-5 flex flex-col gap-2.5 sm:flex-row sm:items-center">
			<div
				class="grid shrink-0 grid-cols-3 rounded-xl border border-hairline bg-paper p-0.5 text-xs font-semibold sm:inline-flex"
				role="group"
				aria-label="Einträge filtern"
			>
				<button
					type="button"
					aria-pressed={activeTypeFilter === 'all'}
					onclick={() => {
						activeTypeFilter = 'all';
						void refreshEntries(searchQuery, 'all', false);
					}}
					class="min-h-9 whitespace-nowrap rounded-lg px-2.5 tabular-nums transition cursor-pointer sm:px-3 {activeTypeFilter ===
					'all'
						? 'bg-basel-ink text-white shadow-2xs'
						: 'text-stone-600 hover:text-basel-ink'}"
				>
					Alle ({counts.total})
				</button>
				<button
					type="button"
					aria-pressed={activeTypeFilter === 'lexicon'}
					onclick={() => {
						activeTypeFilter = 'lexicon';
						void refreshEntries(searchQuery, 'lexicon', false);
					}}
					class="min-h-9 whitespace-nowrap rounded-lg px-2.5 tabular-nums transition cursor-pointer sm:px-3 {activeTypeFilter ===
					'lexicon'
						? 'bg-basel-ink text-white shadow-2xs'
						: 'text-stone-600 hover:text-basel-ink'}"
				>
					Wörter ({counts.words + counts.idioms})
				</button>
				<button
					type="button"
					aria-pressed={activeTypeFilter === 'phrase'}
					onclick={() => {
						activeTypeFilter = 'phrase';
						void refreshEntries(searchQuery, 'phrase', false);
					}}
					class="min-h-9 whitespace-nowrap rounded-lg px-2.5 tabular-nums transition cursor-pointer sm:px-3 {activeTypeFilter ===
					'phrase'
						? 'bg-basel-ink text-white shadow-2xs'
						: 'text-stone-600 hover:text-basel-ink'}"
				>
					Sätze ({counts.phrases})
				</button>
			</div>

			<!-- Search Input with instant clear -->
			<div class="relative flex-1">
				<svg
					class="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-stone-500"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
				>
					<circle cx="11" cy="11" r="7" />
					<path stroke-linecap="round" d="M20 20l-3.5-3.5" />
				</svg>
				<input
					type="text"
					inputmode="search"
					bind:value={searchQuery}
					oninput={scheduleSearch}
					placeholder="Wort, Satz oder Variante suchen…"
					aria-label="Im Wörterbuch suchen"
					class="min-h-10 w-full rounded-xl border border-hairline bg-white py-2 pr-10 pl-10 text-sm text-basel-ink transition focus:border-basel-ink focus:outline-none"
				/>
				{#if searchQuery}
					<button
						type="button"
						onclick={() => {
							searchQuery = '';
							void refreshEntries('', activeTypeFilter, false);
						}}
						aria-label="Suche leeren"
						class="absolute top-1/2 right-1.5 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-stone-500 hover:bg-surface-subtle hover:text-basel-ink cursor-pointer"
					>
						×
					</button>
				{/if}
			</div>
		</div>

		<a class="sr-only focus:not-sr-only" href="#nach-woerterbuch">Wörterbuch überspringen</a>
		<div class="space-y-3 transition-opacity {loadingEntries ? 'opacity-50' : 'opacity-100'}">
			{#each entries as entry (entry.id)}
				<GlossaryCard
					{entry}
					{votes}
					flagged={flaggedIds[entry.id]}
					isModerator={data.isModerator}
					onVote={handleVote}
					onFlag={handleFlag}
					onTryTranslate={(e) => load(e.de)}
					onAddVariant={(e) => openVariantSheet(e)}
					onCorrect={(e) => openCorrectionSheet(e)}
				/>
			{:else}
				<div class="rounded-2xl border border-dashed border-stone-300 bg-white p-8 text-center">
					<p class="text-sm font-medium text-stone-600">
						{(engine === 'browser' || !pwa.isOnline) && !snapshot
							? 'Im lokalen Ausschnitt kein Treffer'
							: 'Kein Treffer'} für «{searchQuery}».
					</p>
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

		<!-- Pagination: Load More & Back to Translator -->
		<div class="mt-6 flex flex-wrap items-center justify-between gap-3">
			{#if hasMore}
				<button
					type="button"
					disabled={loadingMore}
					onclick={() => void refreshEntries(searchQuery, activeTypeFilter, true)}
					class="inline-flex min-h-10 items-center gap-2 rounded-xl border border-hairline bg-white px-5 text-sm font-semibold text-basel-ink shadow-2xs transition hover:bg-surface-subtle disabled:opacity-50 cursor-pointer"
				>
					{loadingMore ? 'Lade…' : 'Mehr anzeigen'}
				</button>
			{:else}
				<span></span>
			{/if}

			<a
				id="nach-woerterbuch"
				class="text-xs font-semibold text-stone-600 underline decoration-stone-300 underline-offset-4 transition hover:text-basel-ink"
				href="#uebersetzer"
			>
				↑ Zurück zum Übersetzer
			</a>
		</div>
	</div>
</section>
<!-- Unified Contribute / Correction / Variant Sheet -->
<ContributeSheet
	bind:open={sheetOpen}
	context={sheetContext}
	onEntryCreated={(entry, pending) => {
		if (!pending) {
			void syncDictionary();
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
	onSaved={showToast}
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
