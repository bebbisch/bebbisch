<script lang="ts">
	import type { PageData } from './$types';
	let { data }: { data: PageData } = $props();
</script>

<svelte:head>
	<title>Datenschutz – Bebbisch.ch</title>
</svelte:head>

<section class="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-10">
	<div class="mb-6">
		<a
			href="/"
			class="inline-flex min-h-9 items-center gap-1 text-xs font-semibold text-stone-600 hover:text-basel-ink transition"
		>
			← Zurück
		</a>
		<h1 class="mt-2 text-2xl font-extrabold tracking-tight text-basel-ink sm:text-3xl">Datenschutz</h1>
		<p class="mt-1 text-xs text-stone-600">Stand: Dezember 2026 · Schweizer Datenschutzgesetz (revDSG)</p>
	</div>

	<div class="space-y-4 text-sm leading-relaxed text-stone-700">
		<div class="rounded-2xl border border-hairline bg-white p-5">
			<h2 class="text-sm font-bold text-basel-ink">1. Keine Tracker, keine Werbung</h2>
			<p class="mt-1.5">
				<strong>Bebbisch.ch</strong> ist ein offenes, nicht-kommerzielles Community-Projekt. Wir nutzen kein Analytics,
				keine Werbe-Cookies und speichern normale Übersetzungen nicht in einer Datenbank.
			</p>
		</div>

		<div class="rounded-2xl border border-hairline bg-white p-5">
			<h2 class="text-sm font-bold text-basel-ink">2. Deine Übersetzungstexte</h2>
			<ul class="mt-2 list-disc space-y-1.5 pl-5">
				<li>
					<strong>Wörterbuch-Treffer &amp; Offline:</strong> Direkt beantwortet, ohne Daten an Dritte.
				</li>
				<li>
					<strong>Online</strong> · Bereits beim Tippen gehen Texte an diesen Server.
					{#if data.external}Freie Texte können an den konfigurierten KI-Dienst übermittelt werden.
					{:else if data.local}Freie Texte verarbeitet das eigene Servermodell. Bei Ausfall greifen lokale
						Regeln.
					{:else}Die Übersetzung verwendet Wörterbuch und Regeln.{/if}
					Beim Diktat kann der Browser Audio an einen externen Dienst senden.
				</li>
				<li>
					<strong>Lokal</strong> · Übersetzung und Suche finden auf deinem Gerät statt. Wörterbuch und Modelldateien
					werden heruntergeladen. Abstimmen, Melden und Einreichen benötigen eine Verbindung. Diktat bleibt ausgeschaltet.
				</li>
				<li>
					Bis zu fünf Eingaben mit höchstens 80 Zeichen bleiben als Verlauf auf diesem Gerät. Du kannst ihn
					unter «Zuletzt» löschen. Wörterbuch, Modelldateien und Einstellungen bleiben bis zum Löschen der
					Websitedaten oder einer Speicherbereinigung. Die Trainingsfreigabe und der Spitzname gelten für die
					Sitzung im Tab.
				</li>
				<li>
					Beim Abstimmen hilft ein zufälliges Cookie (ein Jahr), doppelte Stimmen im selben Browser zu
					verhindern. Die Datenbank speichert die Kennung mit der Bewertung.
				</li>
			</ul>
		</div>

		<div class="rounded-2xl border border-hairline bg-white p-5">
			<h2 class="text-sm font-bold text-basel-ink">3. Community-Beiträge, Training &amp; Varianten</h2>
			<p class="mt-1.5">
				Eingereichte Wörter, Sätze (auch über <a
					href="/trainieren"
					class="underline decoration-stone-300 hover:text-basel-ink"
				>
					/trainieren
				</a>), Varianten und Korrekturen werden automatisch auf persönliche Daten (E-Mail, Telefon, IBAN, AHV)
				geprüft. Beiträge einschliesslich Spitzname und Hinweisen werden {data.direct
					? 'gegebenenfalls sofort'
					: 'nach Freigabe'} öffentlich unter
				<a
					data-sveltekit-reload
					href="/api/export?format=jsonl"
					class="underline decoration-stone-300 hover:text-basel-ink"
				>
					CC BY-SA 4.0
				</a>
				veröffentlicht. Problematische Einträge lassen sich jederzeit über <strong>⚑</strong> melden.
			</p>
			<p class="mt-3">
				In der <a href="/trainieren/saetze" class="underline">Satzwerkstatt</a> speichern wir beim Einreichen oder Prüfen eine zufällige Browserkennung (Cookie bebbisch_writer, ein Jahr). Um Mehrfachprüfungen zu vermeiden, speichern wir nur Hashwerte der Kennung und gegebenenfalls der Konto-ID bei den Beiträgen und Entscheidungen. Zur Moderation speichern wir auch Zeitpunkt und Einwilligung. Nur die Moderation sieht ungeprüfte Texte.
			</p>
			<p class="mt-2">
				Nach gesonderter Zustimmung zum Modelltraining, zwei positiven Prüfungen und ausdrücklicher Freigabe erscheinen Sätze mit Auftragsdaten ohne Konto- und Browserkennungen im öffentlichen JSON-Export unter CC BY-SA 4.0. Bei einer Rücknahme löschen wir Beitrag und Prüfungen. Bereits verteilte Kopien und trainierte Modelle bleiben davon unberührt.
			</p>
		</div>

		<div class="rounded-2xl border border-hairline bg-white p-5">
			<h2 class="text-sm font-bold text-basel-ink">4. Hosting &amp; Kontakt</h2>
			<p class="mt-1.5">
				Selbstgehostet auf Cloudron (technische Logs zur Störungsbehebung; Session-Cookie nur beim freiwilligen
				Moderations-Login). Kontakt &amp; Löschungsanfragen über
				<a
					href="https://github.com/bebbisch/bebbisch"
					target="_blank"
					rel="noreferrer"
					class="underline decoration-stone-300 hover:text-basel-ink"
				>
					GitHub
				</a>
				oder <code>sali@bebbisch.ch</code>.
			</p>
		</div>
	</div>
</section>
