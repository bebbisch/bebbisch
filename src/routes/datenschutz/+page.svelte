<svelte:head>
	<title>Datenschutz &amp; Transparenz – Bebbisch.ch</title>
</svelte:head>

<section class="mx-auto max-w-3xl px-4 py-10 sm:px-6">
	<h1 class="text-3xl font-extrabold tracking-tight text-stone-900">
		Datenschutz &amp; Transparenz
	</h1>
	<p class="mt-2 text-sm text-stone-600">
		Stand: Dezember 2026 · Ausgerichtet auf das revidierte Schweizer Datenschutzgesetz (revDSG).
	</p>

	<div class="mt-8 space-y-6 text-sm leading-relaxed text-stone-700">
		<div class="rounded-2xl border border-stone-200 bg-white p-5">
			<h2 class="text-base font-bold text-stone-900">1. Grundsatz: So wenig Daten wie möglich</h2>
			<p class="mt-2">
				<strong>Bebbisch.ch</strong> ist ein offenes, nicht-kommerzielles Community-Projekt. Wir setzen
				<strong>keine Werbe-Tracker, kein Google Analytics und keine Marketing-Cookies</strong> ein.
				Normale Übersetzungen werden <strong>nicht</strong> in unserer Datenbank gespeichert.
			</p>
		</div>

		<div class="rounded-2xl border border-stone-200 bg-white p-5">
			<h2 class="text-base font-bold text-stone-900">2. Was passiert mit deinen Übersetzungstexten?</h2>
			<ul class="mt-2 list-disc space-y-2 pl-5">
				<li>
					<strong>Exakte Treffer im Community-Glossar:</strong> Werden direkt auf unserem eigenen Server
					beantwortet, ohne Daten an Dritte zu senden.
				</li>
				<li>
					<strong>Server-KI (z. B. Apertus via Public AI / Infomaniak):</strong> Für freie Texte wird der
					eingegebene Satz verschlüsselt (HTTPS) an den konfigurierten Open-Weight-KI-Endpunkt gesendet.
					Wir speichern deine Eingaben dabei nicht. Bitte gib in diesem Modus keine streng vertraulichen
					Personendaten ein.
				</li>
				<li>
					<strong>100 % Lokal im Browser (WebGPU / WASM):</strong> In diesem Modus wird das Modell
					einmalig von Hugging Face in deinen Browser geladen — deine Texte verlassen dein Gerät
					<strong>gar nicht</strong>. Ideal für sensible oder private Texte!
				</li>
			</ul>
		</div>

		<div class="rounded-2xl border border-stone-200 bg-white p-5">
			<h2 class="text-base font-bold text-stone-900">3. Community-Beiträge, Korrekturen &amp; Schutz sensibler Daten</h2>
			<ul class="mt-2 list-disc space-y-2 pl-5">
				<li>
					Wenn du aktiv einen <strong>neuen Satz</strong> oder einen
					<strong>Verbesserungsvorschlag</strong> einreichst, wird der Text zuerst automatisch auf
					offensichtliche Personendaten (z. B. E-Mail-Adressen, Telefonnummern, IBAN, AHV-Nummern)
					geprüft und landet zunächst <strong>nicht öffentlich</strong> in der Moderations-Warteschlange.
				</li>
				<li>
					Erst nach Prüfung erscheinen freigegebene Sätze im öffentlichen Glossar und im offenen
					Datensatz (<a href="/api/export?format=jsonl" class="underline">CC BY-SA 4.0</a>).
				</li>
				<li>
					<strong>Eintrag melden / löschen:</strong> Über den <em>Melden</em>-Button bei jedem Eintrag
					kannst du problematische oder versehentlich eingereichte Inhalte sofort ausblenden lassen.
				</li>
			</ul>
		</div>

		<div class="rounded-2xl border border-stone-200 bg-white p-5">
			<h2 class="text-base font-bold text-stone-900">4. Hosting, Netzwerk &amp; Cookies</h2>
			<p class="mt-2">
				Die Anwendung läuft selbstgehostet auf einem Cloudron-Server (inkl. technischer Server-Logs zur
				Störungsbehebung) und kann über ein vorgelagertes CDN/DNS-Netzwerk (z. B. Cloudflare)
				ausgeliefert werden. Ein technisch notwendiges Session-Cookie wird ausschliesslich beim
				freiwilligen Moderations-Login (Cloudron OIDC) gesetzt.
			</p>
		</div>

		<div class="rounded-2xl border border-stone-200 bg-white p-5">
			<h2 class="text-base font-bold text-stone-900">5. Kontakt &amp; Löschungsanfragen</h2>
			<p class="mt-2">
				Bei Fragen zum Datenschutz, zur Löschung eines Beitrags oder zum Open-Source-Projekt erreichst
				du das Projekt-Team über GitHub (
				<a
					href="https://github.com/bebbisch/bebbisch"
					target="_blank"
					rel="noreferrer"
					class="underline"
				>
					github.com/bebbisch/bebbisch
				</a>
				) oder per E-Mail an <code>sali@bebbisch.ch</code>.
			</p>
		</div>
	</div>
</section>
