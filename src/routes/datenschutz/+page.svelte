<svelte:head>
	<title>Datenschutz – Bebbisch.ch</title>
</svelte:head>

<section class="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-10">
	<div class="mb-6">
		<a
			href="/"
			class="inline-flex min-h-9 items-center gap-1 text-xs font-semibold text-stone-500 hover:text-basel-ink transition"
		>
			← Zurück
		</a>
		<h1 class="mt-2 text-2xl font-extrabold tracking-tight text-basel-ink sm:text-3xl">
			Datenschutz
		</h1>
		<p class="mt-1 text-xs text-stone-500">
			Stand: Dezember 2026 · Schweizer Datenschutzgesetz (revDSG)
		</p>
	</div>

	<div class="space-y-4 text-sm leading-relaxed text-stone-700">
		<div class="rounded-2xl border border-hairline bg-white p-5">
			<h2 class="text-sm font-bold text-basel-ink">1. Keine Tracker, keine Werbung</h2>
			<p class="mt-1.5">
				<strong>Bebbisch.ch</strong> ist ein offenes, nicht-kommerzielles Community-Projekt. Wir nutzen
				kein Analytics, keine Werbe-Cookies und speichern normale Übersetzungen nicht in einer Datenbank.
			</p>
		</div>

		<div class="rounded-2xl border border-hairline bg-white p-5">
			<h2 class="text-sm font-bold text-basel-ink">2. Deine Übersetzungstexte</h2>
			<ul class="mt-2 list-disc space-y-1.5 pl-5">
				<li>
					<strong>Wörterbuch-Treffer &amp; Offline:</strong> Direkt beantwortet, ohne Daten an Dritte.
				</li>
				<li>
					<strong>Eigenes Server-Modell (Online):</strong> Freie Texte werden verschlüsselt (HTTPS) direkt
					auf diesem Server durch unser eigenes Open-Source-Sprachmodell (<code>Bebbisch-MT</code>) übersetzt –
					ohne fremde KI-Anbieter und ohne Speicherung der Eingabetexte.
				</li>
				<li>
					<strong>Lokal-Modus (Offline im Browser):</strong> Das Sprachmodell läuft 100 % auf deinem Gerät
					(WebGPU/WASM) — kein Text verlässt deinen Browser.
				</li>
				<li>
					<strong>App-Speicher (PWA):</strong> Letzte Eingaben, deine Trainings-Einstellungen und das
					Wörterbuch werden lokal auf deinem Gerät zwischengespeichert, damit die App auch offline funktioniert.
				</li>
			</ul>
		</div>

		<div class="rounded-2xl border border-hairline bg-white p-5">
			<h2 class="text-sm font-bold text-basel-ink">3. Community-Beiträge, Training &amp; Varianten</h2>
			<p class="mt-1.5">
				Eingereichte Wörter, Sätze (auch über <a href="/trainieren" class="underline decoration-stone-300 hover:text-basel-ink">/trainieren</a>),
				Varianten und Korrekturen werden automatisch auf persönliche Daten (E-Mail, Telefon, IBAN, AHV)
				geprüft und erst nach kurzer Freigabe öffentlich unter
				<a href="/api/export?format=jsonl" class="underline decoration-stone-300 hover:text-basel-ink">
					CC BY-SA 4.0
				</a>
				veröffentlicht. Problematische Einträge lassen sich jederzeit über <strong>⚑</strong> melden.
			</p>
		</div>

		<div class="rounded-2xl border border-hairline bg-white p-5">
			<h2 class="text-sm font-bold text-basel-ink">4. Hosting &amp; Kontakt</h2>
			<p class="mt-1.5">
				Selbstgehostet auf Cloudron (technische Logs zur Störungsbehebung; Session-Cookie nur beim
				freiwilligen Moderations-Login). Kontakt &amp; Löschungsanfragen über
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
