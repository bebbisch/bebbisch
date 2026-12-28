# Bebbisch 0.8.0 · Vergleich von ByT5 v2 und v3

28. Dezember 2026 · **Entscheidung für v2**. Der Kandidat v3 erzielt im direkten Vergleich weniger exakte Treffer und verändert in mehreren Sätzen den Sinn. Die gemessenen Verbesserungen bei einzelnen Formulierungen reichen für einen Modellwechsel nicht aus. Die Produktion bleibt auf `patattzel/bebbisch-mt-v2-onnx`.

## Messung

Die lokale Anwendung verwendete den Release-Build `2ea873e`, eine PostgreSQL-16-Testkopie mit 1’258 öffentlichen Wörterbucheinträgen und die jeweilige INT8-Version auf derselben macOS-CPU. Die Prüfsummen der v2-Modelldateien entsprechen der [festen Revision](https://huggingface.co/patattzel/bebbisch-mt-v2-onnx/tree/75789b7a90c309a095f94ac2a399b4829a33bb8f). Alle 160 v2-Ausgaben stimmen mit der lokalen Freigabeprüfung überein. Ein separater Linux-Lauf von v2 wäre aufgrund plattformspezifischer Unterschiede kein gleichwertiger Vergleich.

| Test | Fälle | chrF v2 | chrF v3 | Exakt v2 | Exakt v3 |
|---|---:|---:|---:|---:|---:|
| Hochdeutsch → modern, App | 60 | 84,86 | 81,60 | 19 | 15 |
| Hochdeutsch → traditionell, App | 60 | 81,07 | 79,70 | 16 | 13 |
| Baseldeutsch → Hochdeutsch, App | 40 | 80,24 | 74,60 | 6 | 1 |
| **Vollständige App** | **160** | **82,28** | **79,14** | **41** | **29** |
| Rohmodell ohne App-Verarbeitung | 160 | 79,52 | 77,23 | 35 | 25 |

Die App nutzte pro Modell 156 ONNX-Antworten und dieselben vier Wörterbuchtreffer. v3 erzielte bei 45 Ausgaben einen höheren chrF, bei 67 einen tieferen und bei 48 denselben Wert. Sieben v2- und 13 v3-Ausgaben erhielten den Status «unsicher». Verbotene Formen traten in zwei respektive drei Ausgaben auf. Exakte Treffer berücksichtigen Normalisierung und zugelassene Varianten. Der chrF misst die Überlappung von Zeichenfolgen und ist keine Prozentangabe zur inhaltlichen Richtigkeit.

Ein gepaarter Bootstrap über die Eingaben ergab für die Differenz v3 minus v2 ein 95-%-Intervall von −4,93 bis −1,42 chrF für die App und von −4,11 bis −0,41 für das Rohmodell. Für 10’000 Stichproben mit Zurücklegen blieben die 60 deutschen Eingaben mit je zwei Schreibweisen zusammen. Die 40 Dialekteingaben wurden separat gezogen. Das Intervall beschreibt die Unsicherheit auf dieser Auswahl. Die bekannten Referenzen dienen auch der Entwicklung von App-Regeln. Sie ersetzen keine unabhängige Bewertung.

## Was sich sprachlich ändert

- **Gegenstände** · Bei «Nimm bitte ein Taschentuch und einen Regenschirm mit!» verdoppelt v2 im Rohmodell den Schirm. Die App korrigiert das zu «Nimm bitte es Nastuech und e Schirm mit!». v3 liefert «Nimm bitte e Schirm und e Billett mit!». Die App erkennt das fehlende Taschentuch und warnt.
- **Frageabsicht** · «Warum gehst du nicht mit ihnen?» ergibt bei v2 «Wieso gohsch nid mit ihne?». Bei v3 erscheint «Wo isch nid mit ihne?» ohne Warnung. Eine Warum-Frage wird zu einer Ortsfrage.
- **Grammatik** · Beim Satz über das in der Küche vergessene Sackmesser stellt v3 «liegen lassen» wieder her. Der Artikel in «meinen Sackmesser» bleibt falsch.
- **Verbesserung im traditionellen Profil** · Bei «Wenn es morgen nicht regnet, gehen wir in den Zoo Basel» fällt in v3 das störende «go» vor «rägnet» weg.
- **Chrome mit lokalem v3-Server** · Beim Satz über das hingefallene Mädchen bleibt «heimfalle» in beiden Schreibweisen problematisch. Die traditionelle Ausgabe wiederholt zusätzlich einen Teilsatz. Der Warnhinweis und die Sperre für ungeprüfte Vorschläge funktionieren. Bei der Fahrt nach Riehen fügt v3 ein überflüssiges «goh» an.

## Training und Sicherung

Das [Colab-Notebook](../ml/Bebbisch_MT_v3_ByT5_080.ipynb) trainierte `google/byt5-small` mit dem öffentlichen Korpus von `2ea873e` auf einer NVIDIA L4. Von 11’418 Rohpaaren blieben nach der Gewichtung 9’563 Trainingsbeispiele. Acht Epochen mit effektiver Batchgrösse 32 und Seed 42 ergaben 2’392 Schritte. Die Validierung nutzte 493 separate Beispiele.

| Epoche | 1 | 2 | 3 | 4 | 5 | **6** | 7 | 8 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Validierungs-chrF | 62,08 | 68,80 | 71,43 | 72,41 | 73,09 | **73,92** | 72,97 | 73,68 |

Der Trainer wählte `checkpoint-1794`. Trotz der Meldung zu zwei Embedding-Schlüsseln sind die gespeicherten Gewichte bytegleich mit diesem Checkpoint. Der CPU-Test und der lokale App-Lauf funktionieren. Die Validierung und die Referenzmessung verwenden unterschiedliche Sätze. Nur die Messung auf identischen Eingaben erlaubt einen direkten Vergleich mit v2.

Der erste Export scheiterte beim Import von `resolve_revision`. Die im Repository vorgesehene Versionsgrenze für `diffusers` behebt den Konflikt mit `huggingface-hub<1`. Der korrigierte Export umfasst 548’739’132 Byte für beide ONNX-Dateien zusammen.

| Datei | SHA-256 |
|---|---|
| `best/model.safetensors` | `e05745eb75739f339c84bc5c32d67c3f4202fd8c8544453c442579d7f77ff809` |
| `onnx/encoder_model_quantized.onnx` | `b654ad573d840b889f6ed5f8b1933c7468331e5b138250831f2f75d8a0a5dd70` |
| `onnx/decoder_model_merged_quantized.onnx` | `09e89df07b96fa1f7f2367580224200fc39de1e47c3b35849db62b64d34f5714` |


## Weitere Prüfungen

Der [separate Prüfsatz](../data/eval/blind-v1.jsonl) ergab je Modell 180 Ausgaben aus 120 Eingaben. Weder diese Texte noch die 100 Eingaben des Referenztests kamen nach Vereinheitlichung von Grossschreibung, Satzzeichen und Abständen als ganze Eingabe im v3-Trainingssplit vor. Das schliesst Ähnlichkeiten und Überschneidungen mit dem Vortraining nicht aus.

- 26 der 180 Ausgaben waren bei beiden Modellen identisch. Alle 27 Ausgaben mit Ziffern in der Eingabe behielten deren Reihenfolge bei. v2 warnte in 14 und v3 in 11 Fällen. Die Zahl der Warnungen allein erlaubt kein Qualitätsurteil.
- Die Gasse hinter dem Rathaus ist bei v3 «gspörrt», was die Bedeutung besser trifft als «gredt» bei v2. Bei «S darf niemert vor em Achti ine» führen beide Modelle in die Irre. v3 erfindet ein Abendessen.
- In 17 zusätzlichen Ausgaben je Modell blieben unter anderem Bestellcode, URL, Zeiten, Gleise und das Ende des 400-Zeichen-Satzes erhalten. Beim Tramausfall macht v3 aus «ausfällt» die problematischen Formen «uffällt» und «uffellt». Die App warnt in beiden Schreibweisen. Die einfache Suche nach der exakten Zeichenfolge «uffallt» erfasst diese Varianten nicht.
- Zwei zufällig sortierte Bögen enthalten je 360 Ausgaben ohne Modellnamen. Die Zuordnung liegt getrennt vor. Eine unabhängige Beurteilung durch Basler Sprecherinnen und Sprecher steht noch aus.

## Nachvollziehen und weiterarbeiten

Mit den beiden entpackten ONNX-Paketen nacheinander dieselbe lokale Installation starten. `LOCAL_ONNX_ARCH=byt5`, `LOCAL_ONNX_DTYPE=q8` und `LOCAL_ONNX_MODEL` auf den absoluten Pfad des jeweiligen Pakets setzen. Beide Modelle mit derselben Datenbank und deaktiviertem externem Sprachmodell prüfen. Für die Rohmessung dieselben Modellvariablen an den Prüfprozess weitergeben.

```sh
node scripts/eval-de-bs.mjs --direction=both --url=http://127.0.0.1:54501 \
  --expect-model="$LOCAL_ONNX_MODEL" --expect-count=156 --out=app.json
node scripts/eval-de-bs.mjs --direction=both --raw \
  --expect-model="$LOCAL_ONNX_MODEL" --expect-count=160 --out=raw.json
```

Für einen weiteren Kandidaten zuerst neue, unabhängig geprüfte Satzpaare für die Rückübersetzung sammeln. Vorrang haben Fragewörter, Modalität und die Zuordnung mehrerer Gegenstände. Testeingaben vom Training getrennt halten. Weder die Ursache des Rückgangs noch der Anteil der Quantisierung lässt sich allein aus dem Vergleich der zwei INT8-Pakete ableiten.
