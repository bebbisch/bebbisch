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
	const needsSameConfirm = $derived(
		!linked && Boolean(modern.trim()) && modern.trim() === traditional.trim() && !same
	);
	const valid = $derived(
		license &&
			!busy &&
			Boolean(de.trim()) &&
			Boolean(linked ? current.trim() : modern.trim() || traditional.trim()) &&
			!unchanged &&
			!duplicate &&
			!needsSameConfirm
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
			'button:enabled,input:enabled,textarea:enabled,a[href],select:enabled,summary'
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
	class="m-auto max-h-[92dvh] w-[min(94vw,32rem)] overflow-y-auto rounded-3xl border border-hairline bg-white p-5 text-sm text-basel-ink shadow-2xl backdrop:bg-basel-ink/40 backdrop:backdrop-blur-[2px] sm:p-6"
>
	<form onsubmit={save} class="space-y-4">
		<div class="flex items-start justify-between gap-2">
			<div>
				<h2 class="text-lg font-bold tracking-tight sm:text-xl" id="dialog-title">{title}</h2>
				<p class="mt-0.5 text-xs text-stone-600">
					{linked
						? 'Die Redaktion prüft deinen Vorschlag am bestehenden Eintrag.'
						: 'Öffentlicher Beitrag fürs Wörterbuch – bitte keine persönlichen Daten eingeben.'}
				</p>
			</div>
			<button
				type="button"
				disabled={busy}
				aria-label="Schliessen"
				onclick={close}
				class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-lg text-stone-500 transition hover:bg-surface-subtle hover:text-basel-ink"
			>
				×
			</button>
		</div>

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

		{#if reverse && context.sourceText}
			<div class="rounded-xl bg-paper px-3 py-2 text-xs text-stone-700">
				Ausgangstext: <strong class="text-basel-ink">{context.sourceText}</strong>
			</div>
		{/if}

		<div class="space-y-3">
			<div>
				<label for="contrib-de" class="mb-1 block text-xs font-semibold text-basel-ink">Hochdeutsch</label>
				<input
					id="contrib-de"
					type="text"
					readonly={linked && !reverse}
					bind:value={de}
					required
					maxlength="240"
					placeholder="z. B. Regenschirm"
					class="w-full rounded-xl border border-hairline px-3.5 py-2.5 text-base text-basel-ink transition read-only:bg-paper read-only:text-stone-600 focus:border-basel-ink focus:outline-none"
				/>
			</div>

			{#if !linked || (!reverse && style === 'modern')}
				<div>
					<label for="contrib-mod" class="mb-1 block text-xs font-semibold text-basel-ink">
						Modernes Baseldütsch
						{#if !linked}<span class="font-normal text-stone-500">(mind. 1 Form genügt)</span>{/if}
					</label>
					<input
						id="contrib-mod"
						type="text"
						bind:value={modern}
						maxlength="240"
						readonly={!linked && reverse && style === 'modern'}
						placeholder="Heutige Schreibweise …"
						class="w-full rounded-xl border border-hairline px-3.5 py-2.5 text-base text-basel-ink transition read-only:bg-paper focus:border-basel-ink focus:outline-none"
					/>
				</div>
			{/if}

			{#if !linked || (!reverse && style === 'traditional')}
				<div>
					<label for="contrib-trad" class="mb-1 block text-xs font-semibold text-basel-red">
						Traditionelles Baseldytsch
						{#if !linked}<span class="font-normal text-stone-500">(optional)</span>{/if}
					</label>
					<input
						id="contrib-trad"
						type="text"
						bind:value={traditional}
						maxlength="240"
						readonly={!linked && reverse && style === 'traditional'}
						placeholder="Klassisches Baseldytsch …"
						class="w-full rounded-xl border border-hairline px-3.5 py-2.5 text-base text-basel-ink transition read-only:bg-paper focus:border-basel-red focus:outline-none"
					/>
				</div>
			{/if}

			{#if !linked && (!modern.trim() || !traditional.trim() || modern.trim() === traditional.trim())}
				<label
					class="flex items-start gap-2.5 rounded-xl px-3 py-2 text-xs transition {needsSameConfirm
						? 'border border-amber-300 bg-amber-50 text-amber-950 font-medium'
						: 'bg-paper/80 text-stone-700'}"
				>
					<input
						type="checkbox"
						bind:checked={same}
						class="mt-0.5 h-4 w-4 shrink-0 rounded border-stone-300 accent-basel-ink"
					/>
					<span>
						In beiden Stilen gleich geschrieben
						{#if needsSameConfirm}
							<span class="block text-[11px] font-normal text-amber-900">
								Bitte kurz anhaken, da Modern und Traditionell identisch sind.
							</span>
						{/if}
					</span>
				</label>
			{/if}
		</div>

		<details class="group rounded-2xl border border-hairline/80 bg-paper/60 px-3.5 py-2.5 text-xs">
			<summary class="flex items-center justify-between font-semibold text-stone-700 select-none">
				<span>Zusatzangaben: Hinweis, Spitzname{#if !linked}, Varianten{/if} (optional)</span>
				<span class="text-stone-400 transition group-open:rotate-180">▾</span>
			</summary>
			<div class="mt-3 space-y-2.5 border-t border-hairline/80 pt-3">
				{#if !linked}
					<div class="grid gap-2.5 sm:grid-cols-2">
						<div>
							<label for="contrib-vmod" class="mb-1 block font-medium text-stone-700">
								Moderne Varianten (Komma)
							</label>
							<input
								id="contrib-vmod"
								type="text"
								bind:value={extraModern}
								maxlength="240"
								placeholder="z. B. Variante 1, Variante 2"
								class="w-full rounded-xl border border-hairline bg-white px-3 py-2 text-xs text-basel-ink"
							/>
						</div>
						<div>
							<label for="contrib-vtrad" class="mb-1 block font-medium text-stone-700">
								Traditionelle Varianten (Komma)
							</label>
							<input
								id="contrib-vtrad"
								type="text"
								bind:value={extraTraditional}
								maxlength="240"
								placeholder="z. B. Variante 1, Variante 2"
								class="w-full rounded-xl border border-hairline bg-white px-3 py-2 text-xs text-basel-ink"
							/>
						</div>
					</div>
					<div>
						<label for="contrib-sense" class="mb-1 block font-medium text-stone-700">
							Lesart oder Wortart
						</label>
						<input
							id="contrib-sense"
							type="text"
							bind:value={sense}
							maxlength="120"
							placeholder="z. B. Substantiv, Redewendung, Fasnacht"
							class="w-full rounded-xl border border-hairline bg-white px-3 py-2 text-xs text-basel-ink"
						/>
					</div>
				{/if}

				<div class="grid gap-2.5 sm:grid-cols-2">
					<div>
						<label for="contrib-notes" class="mb-1 block font-medium text-stone-700">Hinweis / Kontext</label>
						<input
							id="contrib-notes"
							type="text"
							bind:value={notes}
							maxlength="240"
							placeholder="z. B. Verwendung im Alltag"
							class="w-full rounded-xl border border-hairline bg-white px-3 py-2 text-xs text-basel-ink"
						/>
					</div>
					<div>
						<label for="contrib-author" class="mb-1 block font-medium text-stone-700">
							Öffentlicher Spitzname
						</label>
						<input
							id="contrib-author"
							type="text"
							bind:value={author}
							maxlength="60"
							placeholder="Optional (sonst «Community»)"
							class="w-full rounded-xl border border-hairline bg-white px-3 py-2 text-xs text-basel-ink"
						/>
					</div>
				</div>
			</div>
		</details>

		<label class="flex items-start gap-2.5 text-xs leading-relaxed text-stone-700">
			<input
				type="checkbox"
				bind:checked={license}
				class="mt-0.5 h-4 w-4 shrink-0 rounded border-stone-300 accent-basel-red"
			/>
			<span>
				Ich darf diesen Beitrag veröffentlichen und gebe ihn unter
				<a
					class="font-medium text-basel-ink underline"
					href="https://creativecommons.org/licenses/by-sa/4.0/"
					target="_blank"
					rel="noreferrer"
				>
					CC BY-SA 4.0
				</a>
				frei.
			</span>
		</label>

		{#if unchanged || duplicate}
			<p class="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
				Diese Form steht bereits so im Eintrag – bitte gib eine neue Formulierung ein.
			</p>
		{/if}
		{#if error}
			<p role="alert" class="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
				{error}
			</p>
		{/if}

		<button type="submit" class="action min-h-11 w-full" disabled={!valid}>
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
