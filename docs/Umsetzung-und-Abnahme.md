# Bebbisch · Umsetzung und Abnahme

**28. Dezember 2026** · Arbeitskopie auf Basis von `d6cc303` · lokaler Produktionsbuild `qa-1798493959` · Version 0.7.0

Zum [ursprünglichen Prüfbericht](Bebbisch-Pruefbericht-2026-12-28.html). Die folgenden Resultate stammen aus der lokalen Arbeitskopie. Die öffentliche Installation und die produktiven Daten blieben unverändert.

## Freigabe 0.8.0

Die Messwerte unten stammen aus der Vorabprüfung. Der erste Linux-Lauf ergab 82,09 chrF bei 40 exakten Treffern. Ein zusätzlicher Regressionstest erfasst seither die Verwechslung «es Schirm und es Schirm». Der Image-Bau verwendet eine separate Node-Buildstufe und prüft die Laufzeit mit dem Cloudron-Benutzer. Für 0.8.0 wurden Versionsangaben vereinheitlicht und die Startprüfung wartet auf den Abschluss der Datenmigration. Der Probelauf auf PostgreSQL 16 nutzt einen lokalen Nachbau des bisherigen Schemas mit 1’263 öffentlich exportierten Einträgen. Persönliche Konten und nicht öffentliche Einreichungen sind darin nicht enthalten. Pluralangaben bleiben als Hinweise erhalten. Die Migration übernimmt redaktionelle Kennzeichnungen nur für in der kuratierten Quelle bestätigte Formen.

## Ergebnis

Der 400-Zeichen-Satz endet in beiden Schreibweisen wieder beim Brunnen Nummer 83 um 14:37 Uhr. Der Satz verliert weiterhin eine Nuance des Wunsches «möchten». Die Oberfläche weist darauf hin und sperrt die direkte Einreichung des ungeprüften Vorschlags. Die Korrektur bleibt zugänglich.

**Empfehlung** · ByT5 vorerst beibehalten. Die messbaren Fortschritte stammen aus der Verarbeitung, der Suche und den zusätzlichen Prüfungen. Es gab kein neues Training. Vor dem nächsten Modellentscheid die unabhängige Sprachprüfung abschliessen.

| Bereich | Umsetzung | Nachweis und Grenze |
|---|---|---|
| P0 · Satzende | Server und Browser teilen nach UTF-8-Bytebudget. Fehlendes Endtoken führt zu einem neuen Versuch mit kleineren Abschnitten. Nummern, Zeiten, Links und Absatzgrenzen haben eigene Prüfungen. | Lange Eingabe, zwei Gleise, Bestellung und Tram-Ausfall in beiden Stilen geprüft. Weitere Formulierungen können Sinnfehler enthalten. |
| P1 · Ergebnis | Text, Quelle, Richtung und Stil bestimmen die gültige Antwort. Wechsel verwirft alte Aktionen. Die zweite Form wird direkt aus dem Original berechnet und pro Eingabe zwischengespeichert. | Chrome und Tests mit verspäteten Antworten. Ein Zeichen lässt nur noch eine manuelle Übersetzung zu. |
| P1 · Wörter | Exakte Quellform und Varianten vor Beispielsätzen. Ähnliche Wörter als Vorschlag. Wortdetails folgen der Reihenfolge im Satz. Profile unterscheiden bevorzugte und weitere belegte Formen. Rückrichtung ist Schweizer Standarddeutsch. | «nicht» zeigt keine «Nichte». «Regenschirm» steht vor dem Regensatz. Das Profilverzeichnis deckt bisher ausgewählte Begriffe ab. |
| P1 · Vertrauen | «Offen», «Community-bestätigt» und «Redaktionell geprüft» gelten pro Form. Drei Nettostimmen bestätigen nur in der Community. | Parallele Stimmen, erneute Stimme mit HTTP 409 und getrennte Schreibweisen geprüft. Der zufällige Browser-Cookie gilt ein Jahr. Gelöschte Cookies oder mehrere Geräte lassen sich keiner gemeinsamen Person zuordnen. |
| P1 · Beiträge | Stimme, Korrektur und Veröffentlichung sind getrennt. Eigene Entwürfe je Stil, Vorschau, explizite Lizenzwahl, Filter auch für Spitznamen und Tags. Zweite Form nur auf Wunsch übernehmen. | Ein einseitiger Testbeitrag liess die zweite Form leer. Die Karte blieb als vorgeschlagen sichtbar. Die Zustimmung beim Training gilt für die Browsersitzung des Tabs. |
| P1 · Moderation | Verknüpfte Varianten bleiben am Original. Gleichzeitige Annahme wird serialisiert. Veröffentlichung und Trainingsfreigabe sind getrennt. | PostgreSQL-Test mit zwei gleichzeitigen Freigaben und Test einer alten Karte. Keine produktive Migration durchgeführt. |
| P2 · Lokalbetrieb | Wörterbuchabzug mit Version, ETag, Stand und Hinweis bei flüchtigem Speicher. Abbruch des Downloads, Gerätestatus, lokale Suche und deaktiviertes Diktat. | 1’113 öffentliche Einträge der Testdatenbank statt 100 vorgeladener Einträge. Die Zahl ist keine Messung des Live-Bestands. |
| P2 · Betrieb | Begrenzte CPU-Warteschlange, Abbruch zwischen Segmenten, letzter offener Browserauftrag, Modellzustand und Build-ID, Suchindizes und angepasster Release-Workflow. | PostgreSQL verwendete für «Regenschirm» und «Baaräbli» die neuen Indizes. Eine bereits laufende Generierung kann noch bis zur nächsten Abbruchstelle rechnen. |

## Übersetzung im Vergleich

Dieselben 60 deutschen Sätze in zwei Profilen und 40 Dialektsätze ergeben 160 Ausgaben. Höherer chrF bedeutet mehr übereinstimmende Zeichenfolgen. «Exakt» zählt normalisierte Treffer gegen zugelassene Varianten. Beide Masse können Bedeutungsfehler übersehen.

| Durchlauf | chrF | Exakt | Hinweis |
|---|---:|---:|---|
| Ausgangslage mit ONNX | 81,51 | 39 | Prüfbericht |
| Neue Anwendung mit ONNX und PostgreSQL | **82,28** | **41** | 156 Modellantworten, 4 direkte Treffer, 7 Warnfälle |
| Rohes Modell | 79,52 | 35 | 160 direkte ByT5-Aufrufe ohne Wörterbuch und Korrektur |
| Ausgangslage mit Regeln | 74,00 | 16 | Prüfbericht |
| Neue Regeln mit Speicher-Demo | 73,99 | 16 | Vergleich mit der früheren Demo |
| Neue Regeln mit PostgreSQL | 73,38 | 14 | Eigene Messung mit Testdatenbank |

Das Gesamtergebnis mit Modell steigt um 0,77 Punkte. Modern erreicht 84,86, traditionell 81,07 und die Rückrichtung 80,24. Das Regelwerk allein bleibt schwächer. Die zusätzlichen Warnungen ändern die Vergleichsbasis für den Unsicherheitszähler. Die bekannte Testsammlung wurde zur Fehlerbehebung verwendet. Sie ist kein unabhängiger Nachweis für die Qualität neuer Texte.

### Nachprüfung der sieben Sinnfehler

| Fall | Tatsächliche Ausgabe oder Befund |
|---|---|
| eval-031 | «es Nastuech und e Schirm» und «es Naaseduech und e Rägeschirm» erhalten beide Gegenstände. |
| eval-050 | «häll und ruhig» erhält beide Eigenschaften. |
| eval-047 | **Offen** · «hüte» und «hoofalle» geben das Hinfallen nicht verlässlich wieder. Beide erhalten eine Warnung. Die in WebGPU beobachtete Ausgabe «het gfalle isch» löst ebenfalls einen Hinweis aus. Die geprüften Varianten «umgheit» und «umghait» bleiben akzeptiert. |
| eval-bs2de-005 | Das Fahrrad hat «einen Platten». |
| eval-bs2de-023 | **Offen** · «Danke der Nachmittag, wir gesehen uns am Nachmittag!» bleibt falsch. Die Warnung nennt die fehlende Hilfe. |
| eval-bs2de-033 | «Im Sommer pflücken wir Johannisbeeren hinter dem Haus.» |
| eval-bs2de-040 | «Auf Wiedersehen, kommt gut nach Hause!» gibt den Heimweg wieder. |

Die Änderungen sind kontextabhängige Regeln. [Elf Regressionstests](../tests/meaning-regressions.test.mjs) prüfen die früheren Fehlausgaben separat. Weitere Wortschatzhinweise im Referenzlauf betreffen «Käller» und «Güsel». Die Redaktion sollte passende schweizerische Varianten und vollständige Beispielsätze prüfen.

## Chrome mit Computer Use

Geprüft wurden der lokale Produktionsbuild, ein Update der Web-App, der Onlinebetrieb mit lokaler Server-CPU und das Browsermodell über WebGPU.

- «Taschentuch» ergab «Naselümpe». Nach «X» verschwanden die frühere Antwort und die zugehörigen Aktionen. Eine laufende Langübersetzung wurde durch «Regenschirm» und den Wechsel zu Traditionell ersetzt. «Baaräbli» blieb stehen. Auch ein während des WebGPU-Vergleichs eingegebenes «X» blieb ohne altes Resultat.
- Der Schulsatz zeigte nur «Kind», «heute», «nicht» und «Schule». Traditionell ergab er «S Kind goot hyt nit in d Schuel.» Der Tausch und der Aufruf aus «Zuletzt» ergaben beide den hochdeutschen Ausgangssatz.
- Korrekturdialog mit Fokus im richtigen Feld, Tab und Umschalt+Tab innerhalb des Dialogs, Escape mit Fokusrückgabe. Ein geänderter moderner Entwurf überstand den Wechsel zur traditionellen Form und zurück. Kopieren bestätigte die Aktion.
- Bei 320 × 640 lag die Unterkante von «Kopieren» bei 562 statt rund 1’281 px ab Seitenbeginn. Bei 390 × 844 waren es 526 statt 972 px. Die lange Variantenbeschriftung passte ohne horizontalen Überlauf. Die fixierte Navigation nimmt am unteren Bildrand weiter Platz ein.
- Modelldownload abgebrochen und erneut gestartet. Nach dem Update und simuliertem Offline-Neuladen funktionierte «Regenschirm» → «Baaräbli» auch ohne geladenes Modell. Diktat war deaktiviert. Im lokalen Modus bleiben Basisregeln verfügbar.
- Im Training zeigten sich separate Stimmen pro Stil und unterschiedliche Zähler für vorgeschlagene, offene und bestätigte Karten. Eine zurückgewiesene Zweitstimme wurde sichtbar gemeldet.

## Sprachdaten

Der Standardlauf liest 1’921 Tripel nach dem Ausschluss von 507 gespiegelten Importen. 41 mehrdeutige Tripel wurden zurückgestellt, zwei Dubletten zusammengeführt und zwei reservierte Beispiele ausgeschlossen. Es verbleiben 1’876 Tripel, davon 1’307 synthetisch. Die Konfliktliste `ambiguous.jsonl` enthält 78 Eingaben mit mehreren Zieltexten, darunter zulässige Varianten. Lange natürliche Sätze bleiben eine Datenlücke.

| Export | Training | Validierung |
|---|---:|---:|
| ByT5 | 11’418 | 493 |
| Chat-SFT | 7’094 | 286 |
| GRPO | 5’749 | 195 |

Zusammengehörige Varianten, Richtungen und bekannte Schablonenfamilien bleiben im selben Teil. Der Lauf bricht bei gemeinsamen normalisierten Eingaben je Export ab. Der Testlauf mit fester Zufallsinitialisierung ergab 9’563 gewichtete ByT5-Beispiele. Die effektive Quellenverteilung wird ausgegeben.

Für zusätzliche Beiträge einen versionierten JSON-Abzug von `/api/export?format=json&status=verified` archivieren. `npm run data:build-corpus -- --approved-export=/pfad/export.json` berücksichtigt nur explizit freigegebene Datensätze im Schema 2 mit Quelle, Lizenz und redaktioneller Prüfung aller enthaltenen Formen. Ein einseitiges Testbeispiel erzeugte genau zwei ByT5-Zeilen für Hin- und Rückrichtung. Der Standardlauf verwendet weiterhin die mitgelieferten Quellen. Er liest keine Live-Datenbank.

## Technische Abnahme wiederholen

Node 22 mit TypeScript-Unterstützung und Python 3 verwenden. Typprüfung und Build nacheinander ausführen. Der API-Test prüft die Übereinstimmung zwischen Server-HTML und Clientstart.

```bash
npm ci
npm test
python3 -m unittest discover -s tests
npm run data:build-corpus
python3 ml/train_byt5.py --dry-run
python3 ml/train_qwen3_grpo.py --dry-run
npm run check
BUILD_ID=lokale-abnahme npm run build
```

54 Node-Tests unter Node 22 und 26, sechs Python-Tests, beide Trockenläufe, Korpusbau und Produktionsbuild bestanden. Svelte meldete null Fehler und null Warnungen.

**Nur in einer separaten leeren lokalen Testdatenbank ausführen.** Die Prüfungen schreiben Einträge, Stimmen und einen alten Migrationsstand. Die Verbindungsadresse muss auf diese Wegwerfdatenbank zeigen.

```bash
export DATABASE_URL=postgresql://localhost/bebbisch_test
DISPOSABLE_DATABASE=true node scripts/check-moderation.mjs
EXPECT_DATABASE=postgresql bash scripts/check-built-app.sh rules
unset DATABASE_URL
export LOCAL_ONNX_MODEL=patattzel/bebbisch-mt-v2-onnx
export LOCAL_ONNX_ARCH=byt5
export LOCAL_ONNX_REVISION=75789b7a90c309a095f94ac2a399b4829a33bb8f
bash scripts/check-built-app.sh onnx
```

Die CI prüft bei Pull Requests Tests, Korpus, Build, PostgreSQL und Regeln. Nachts sowie vor Releases prüft sie zusätzlich Modellkennung, Revision und erwartete Modellanteile. Das Image verwendet den geprüften Git-Stand. Die Modelldateien des lokalen Browser- und Serverprojekts umfassen rund 549 MB. Die beiden serverseitig gecachten q8-Gewichtsdateien wurden mit dem separaten Download der festgelegten Revision byteweise verglichen. Für reproduzierbare Installationen die Revision in der Konfiguration setzen. Der Cache allein garantiert keine Version.

Für Messungen `node scripts/measure-translation.mjs http://127.0.0.1:4188 3` gegen einen gestarteten lokalen Build ohne Fremd-API ausführen. Zwei Testdurchgänge mit warmem CPU-Modell ergaben 302–325 ms für kurze Texte, einen Median von 786 ms für sechs mittlere Texte und 3,95–4,36 s für den 400-Zeichen-Satz. Alle zehn Antworten kamen vom Modell. Gleichzeitig lief ein weiterer Referenzlauf. Diese Stichprobe ersetzt keinen Gerätetest. `TRANSLATION_METRICS=true` aktiviert serverseitige Zeitangaben mit Modell, Quelle und Längenklasse ohne Satzinhalte.

## Offene Abnahme vor einem breiten Rollout

1. **Migration** · Datenbank sichern und auf einer Kopie prüfen. Beim ersten Start aktualisiert `v0.8.0-forms-3` die Formstatus. Historische Gesamtstimmen belegen keine einzelne Form. Alte Freigaben ausserhalb passender kuratierter Vorgaben und einseitig markierte Kopien gezielt nachprüfen. Bei Rückkehr auf den alten Stand auch die Datenbank aus der Sicherung wiederherstellen.
2. **Sprachprüfung** · [120 neue Eingaben](../data/eval/blind-v1.jsonl) sind vom Training ausgenommen und redaktionell noch ungeprüft. `node scripts/blind-study.mjs prepare .cache/studie http://127.0.0.1:4188` erzeugt 180 Ausgaben je Modell. Optional eine zweite lokale URL anhängen. Zwei Basler Personen bekommen getrennt A.json und B.json, die Studienleitung behält key.json. Nach dem Ausfüllen `node scripts/blind-study.mjs compare .cache/studie` ausführen, Konflikte unabhängig beurteilen lassen und `node scripts/blind-study.mjs score .cache/studie` verwenden. Die Auswertungslogik wurde mit künstlichen Testwerten separat geprüft. Die vorbereiteten Bögen mit 180 Ausgaben stammen aus `qa-1798493463` vor der letzten Warnungsänderung. Keiner der 120 Ausgangstexte enthält «hingefallen». Es liegen keine menschlichen Bewertungen vor.
3. **Externe Gegenprobe** · Bei geklärtem Zugang und Nutzungsrecht kann SwissDial für die heutige Sprachform ergänzen. Keine externen Daten importiert. Die Quellen und ihre Einordnung stehen im Prüfbericht.
4. **Geräte und Betrieb** · Echte iOS- und Android-Geräte, VoiceOver, Kaltstarts, langsame Verbindungen, reales Diktat, angemeldete OIDC-Moderation und Cloudron-Deployment stehen aus. Zeit bis zum Kopieren und Verständnis der Veröffentlichung mit Testpersonen messen. Kein neues UX-Gesamturteil ohne erneute unabhängige Bewertung.
