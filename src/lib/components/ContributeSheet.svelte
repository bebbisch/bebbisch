<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { checkForSensitiveData } from '$lib/shared/pii';
	import type { GlossaryLikeEntry, DialectStyle, TranslationDirection } from '$lib/shared/offlineTranslator';
	import { forms, primary } from '$lib/shared/lexicon';
	export interface SheetContext {
		mode: 'entry' | 'correction' | 'variant';
		entry?: GlossaryLikeEntry | null;
		style?: DialectStyle;
		direction?: TranslationDirection;
		sourceText?: string;
		currentTranslation?: string;
		prefillDe?: string;
		modelVersion?: string;
	}
	let {
		open = $bindable(false),
		context,
		onEntryCreated,
		onSaved
	}: {
		open: boolean;
		context: SheetContext;
		onEntryCreated?: (e: GlossaryLikeEntry, pending: boolean) => void;
		onSaved?: (message: string) => void;
	} = $props();
	let modal: HTMLDialogElement;
	let previous: HTMLElement | null = null;
	let style = $state<DialectStyle>('modern');
	let de = $state(''),
		modern = $state(''),
		traditional = $state(''),
		notes = $state(''),
		author = $state(''),
		sense = $state('');
	let extraModern = $state(''),
		extraTraditional = $state('');
	let same = $state(false),
		license = $state(false),
		busy = $state(false),
		error = $state('');
	const reverse = $derived(context.direction === 'bs-to-de');
	const linked = $derived(Boolean(context.entry));
	const variant = $derived(context.mode === 'variant');
	const correction = $derived(context.mode === 'correction');
	const title = $derived(
		variant ? 'Variante vorschlagen' : correction ? 'Übersetzung korrigieren' : 'Ins Wörterbuch vorschlagen'
	);
	const current = $derived(reverse ? de : style === 'modern' ? modern : traditional);
	const unchanged = $derived(
		correction &&
			(linked
				? reverse
					? de.trim() === context.entry?.de
					: forms(context.entry!, style).includes(current.trim())
				: current.trim() === context.currentTranslation)
	);
	const duplicate = $derived(variant && context.entry && forms(context.entry, style).includes(current.trim()));
	const valid = $derived(
		license &&
			!busy &&
			de.trim() &&
			(linked ? current.trim() : modern.trim() || traditional.trim()) &&
			!unchanged &&
			!duplicate &&
			(!modern.trim() || modern.trim() !== traditional.trim() || linked || same)
	);
	function init() {
		previous = document.activeElement as HTMLElement;
		style = context.style ?? 'modern';
		if (
			context.entry &&
			correction &&
			!reverse &&
			!context.currentTranslation &&
			!primary(context.entry, style)
		)
			style = style === 'modern' ? 'traditional' : 'modern';
		de =
			(reverse ? context.currentTranslation : context.sourceText) ??
			context.prefillDe ??
			context.entry?.de ??
			'';
		const base = (s: DialectStyle) =>
			variant
				? ''
				: s === style
					? ((reverse ? context.sourceText : context.currentTranslation) ??
						(context.entry ? primary(context.entry, s) : ''))
					: context.entry
						? primary(context.entry, s)
						: '';
		modern = base('modern');
		traditional = base('traditional');
		license = false;
		same = false;
		error = notes = author = sense = extraModern = extraTraditional = '';
		modal.showModal();
		void tick().then(() =>
			modal.querySelector<HTMLInputElement>('input:not([readonly]):not([type=checkbox])')?.focus()
		);
	}
	function close() {
		modal.close();
		open = false;
		previous?.focus();
	}
	$effect(() => {
		if (open) untrack(init);
	});
	function trap(e: KeyboardEvent) {
		if (e.key !== 'Tab') return;
		const items = modal.querySelectorAll<HTMLElement>(
			'button:enabled,input:enabled,textarea:enabled,a[href],select:enabled'
		);
		const first = items[0],
			last = items[items.length - 1];
		if (e.shiftKey && document.activeElement === first) {
			e.preventDefault();
			last?.focus();
		}
		if (!e.shiftKey && document.activeElement === last) {
			e.preventDefault();
			first?.focus();
		}
	}
	const list = (value: string) =>
		value
			.split(',')
			.map((s) => s.trim())
			.filter(Boolean);
	async function save(e: SubmitEvent) {
		e.preventDefault();
		if (!valid) return;
		const common = { notes, authorName: author || 'Community', licenseAccepted: license };
		const pii = checkForSensitiveData(
			de,
			modern,
			traditional,
			notes,
			author,
			sense,
			extraModern,
			extraTraditional
		);
		if (!pii.ok) {
			error = pii.reasons.join(' · ');
			return;
		}
		const body = linked
			? {
					...common,
					entryId: context.entry!.id,
					kind: context.mode,
					direction: context.direction ?? 'de-to-bs',
					dialectStyle: style,
					sourceText: reverse ? context.sourceText : de,
					proposedTranslation: current.trim()
				}
			: {
					...common,
					de,
					bsModern: modern,
					bsTraditional: traditional,
					sameStyle: same && (!modern.trim() || !traditional.trim() || modern.trim() === traditional.trim()),
					sense,
					variantsModern: list(extraModern),
					variantsTraditional: list(extraTraditional),
					modelVersion: context.modelVersion,
					grammarTags: context.modelVersion ? [correction ? 'ki-korrektur' : 'ki-vorschlag'] : []
				};
		busy = true;
		error = '';
		try {
			const res = await fetch(linked ? '/api/suggestions' : '/api/entries', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body)
			});
			const data = await res.json();
			if (!res.ok) {
				error = data.error || 'Bitte Eingabe prüfen.';
				return;
			}
			if (data.entry) onEntryCreated?.(data.entry, data.pending);
			close();
			onSaved?.(
				data.pending ? 'Merci! Dein Vorschlag wartet auf Prüfung.' : 'Merci! Dein Beitrag ist im Wörterbuch.'
			);
		} catch {
			error = 'Senden fehlgeschlagen. Dein Entwurf bleibt erhalten. Bitte erneut versuchen.';
		} finally {
			busy = false;
		}
	}
</script>

<dialog
	bind:this={modal}
	aria-labelledby="dialog-title"
	oncancel={(e) => {
		e.preventDefault();
		if (!busy) close();
	}}
	onkeydown={trap}
	class="m-auto max-h-[92dvh] w-[min(94vw,34rem)] overflow-y-auto rounded-3xl bg-white p-5 text-sm text-basel-ink shadow-xl backdrop:bg-black/40 sm:p-7"
>
	<form onsubmit={save} class="space-y-4">
		<div class="flex items-center justify-between gap-2">
			<h2 class="text-xl font-bold" id="dialog-title">{title}</h2>
			<button type="button" class="chip" disabled={busy} aria-label="Schliessen" onclick={close}>×</button>
		</div>
		<p>
			{linked
				? 'Die Redaktion prüft die ausgewählte Form am bestehenden Eintrag.'
				: 'Die ausgefüllten Felder können öffentlich im Wörterbuch und im Datenexport erscheinen.'} Bitte keine persönlichen
			Daten angeben.
		</p>
		{#if linked && !reverse}
			<div class="toggle" role="group" aria-label="Stil des Vorschlags">
				<button type="button" aria-pressed={style === 'modern'} onclick={() => (style = 'modern')}>
					Modern
				</button>
				<button type="button" aria-pressed={style === 'traditional'} onclick={() => (style = 'traditional')}>
					Traditionell
				</button>
			</div>
		{/if}
		{#if reverse}<p>Ausgangstext · {context.sourceText}</p>{/if}
		<label>Hochdeutsch<input readonly={linked && !reverse} bind:value={de} required maxlength="2000" /></label>
		{#if !linked || (!reverse && style === 'modern')}
			<label>
				Modernes Baseldütsch<input
					bind:value={modern}
					maxlength="2000"
					readonly={!linked && reverse && style === 'modern'}
				/>
			</label>
		{/if}
		{#if !linked || (!reverse && style === 'traditional')}
			<label>
				Traditionelles Baseldytsch<input
					bind:value={traditional}
					maxlength="2000"
					readonly={!linked && reverse && style === 'traditional'}
				/>
			</label>
		{/if}
		{#if !linked}
			{#if !modern.trim() || !traditional.trim() || modern.trim() === traditional.trim()}
				<label><input type="checkbox" bind:checked={same} /> In beiden Stilen gleich</label>{/if}
			<p class="text-xs text-stone-700">Eine Form genügt. Die andere bleibt ohne Bestätigung offen.</p>
			<label>Moderne Varianten (optional, mit Komma trennen)<input bind:value={extraModern} /></label>
			<label>
				Traditionelle Varianten (optional, mit Komma trennen)<input bind:value={extraTraditional} />
			</label>
			<label>Lesart oder Wortart (optional)<input bind:value={sense} /></label>
		{/if}
		<label>Hinweis (optional)<input bind:value={notes} /></label>
		<label>Öffentlicher Spitzname (optional)<input bind:value={author} maxlength="60" /></label>
		<div class="rounded-xl bg-paper p-3 [overflow-wrap:anywhere]">
			<strong>Vorschau</strong>
			<p>
				{de} · {linked
					? reverse
						? context.sourceText
						: current
					: [modern, traditional].filter(Boolean).join(' / ')}{!linked &&
				same &&
				(!modern.trim() || !traditional.trim() || modern.trim() === traditional.trim())
					? ' (beide Stile)'
					: ''}
			</p>
		</div>
		<label>
			<input type="checkbox" bind:checked={license} /> Ich darf diesen Beitrag veröffentlichen und gebe ihn
			unter
			<a
				class="underline"
				href="https://creativecommons.org/licenses/by-sa/4.0/"
				target="_blank"
				rel="noreferrer"
			>
				CC BY-SA 4.0
			</a> frei.
		</label>
		{#if unchanged || duplicate}<p class="text-stone-700">Bitte eine neue Formulierung eingeben.</p>{/if}
		{#if error}<p role="alert" class="text-red-800">{error}</p>{/if}
		<button class="action w-full" disabled={!valid}>
			{busy
				? 'Wird gesendet …'
				: correction
					? 'Korrektur senden'
					: variant
						? 'Variante senden'
						: 'Beitrag einreichen'}
		</button>
	</form>
</dialog>

<style>
	label {
		display: block;
		font-weight: 550;
	}
	input:not([type='checkbox']) {
		display: block;
		width: 100%;
		margin-top: 0.3rem;
		border: 1px solid #aaa59f;
		border-radius: 0.7rem;
		padding: 0.6rem 0.75rem;
		font-size: 1rem;
		font-weight: 400;
	}
	input:read-only:not([type='checkbox']) {
		background: #f4f3f1;
	}
</style>
