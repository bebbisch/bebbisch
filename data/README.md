# Sprachdaten (`data/`)

In diesem Verzeichnis sammeln wir offene, strukturierte Sprachdaten für **modernes Baseldütsch** und **traditionelles Baseldytsch** unter der Lizenz [CC BY-SA 4.0](../DATA_LICENSE.md).

## Struktur

- [`examples/starter-phrases.json`](examples/starter-phrases.json) – 5 ursprüngliche Beispielsätze (`verified`)
- [`core-phrases.json`](core-phrases.json) – 100 handkuratierte Alltagssätze & Redewendungen (Modern & Traditionell, `verified`)
- [`core-glossary.json`](core-glossary.json) – 172 handkuratierte Basler Kernvokabeln für Glossar-Lookups & LLM-RAG (`verified`)
- [`expanded-verbs.json`](expanded-verbs.json) – 112 Basler Verben, Partizipien, Modalverben & Konjunktiv-Formen (`community` zur Prüfung)
- [`expanded-vocabulary.json`](expanded-vocabulary.json) – 140 Alltagsbegriffe, Basler Quartiere, Zeiten, Zahlen & Funktionswörter (`community` zur Prüfung)
- [`expanded-phrases.json`](expanded-phrases.json) – 80 thematische Alltagssätze für ÖV, Einkaufen, Arbeit, Familie & Grammatik (`community` zur Prüfung)
- [`eval/de-bs-golden.jsonl`](eval/de-bs-golden.jsonl) – 60 geprüfte DE→BS-Testsätze für Regressionstests (`npm run eval`)
- [`imported/open-sources.json`](imported/open-sources.json) – Automatisiert importierte, CC BY-SA 4.0-lizenzierte Einträge (SDS Basel `BA 1`, Basler/Baselbieter Ortsnamen, Deutsches Wiktionary, Idiotikon-Belege), erzeugt über `npm run data:import`
- [`imported/wikipedia-baseldytsch-samples.jsonl`](imported/wikipedia-baseldytsch-samples.jsonl) – 635 Baseldeutsche Beispielsätze aus `Kategorie:Artikel uf Baseldytsch` (`npm run data:import:corpus`)
- [`SOURCES.md`](SOURCES.md) – Vollständige Quellen- & Lizenzübersicht inkl. Pflichtangaben

## Beispiel-Format

Ein einzelner Eintrag in JSON sieht so aus:

```json
{
  "id": "bs-core-0020",
  "entry_type": "phrase",
  "de": "Kannst du bitte Brot, Butter und Käse mitbringen?",
  "bs_modern": "Chasch bitte Brot, Anke und Chääs mitbringe?",
  "bs_traditional": "Kasch bitte Broot, Angge und Kääs mitbringe?",
  "variants": {
    "bs_modern": ["Chasch bitte Brot, Butter und Kääs mitbringe?"],
    "bs_traditional": ["Kasch bitte Broot, Anke und Kääs mitbringe?"]
  },
  "grammar_tags": ["lexik", "k-anlaut", "lenisierung"],
  "notes": "«Anke» / «Angge» ist das traditionelle Basler Wort für Butter.",
  "source_name": "Bebbisch.ch Kuratiert",
  "source_url": "",
  "source_license": "CC BY-SA 4.0"
}
```

## Felder

| Feld | Pflicht | Beschreibung |
| :--- | :---: | :--- |
| `id` | ja | Eindeutige Kennung des Eintrags (wird als `slug` in PostgreSQL gespeichert) |
| `entry_type` | nein | `phrase` (Satz, Standard), `word` (Einzelwort/Begriff) oder `idiom` (Redewendung) |
| `de` | ja | Hochdeutsche Referenz (Schweizer Standarddeutsch, ohne `ß`) |
| `bs_modern` | ja | Natürliches, heutiges Baseldütsch |
| `bs_traditional` | ja | Traditionelles Baseldytsch (klassische Lautung & Grammatik) |
| `variants` | nein | Weitere gebräuchliche Schreibweisen oder Formulierungen |
| `grammar_tags` | nein | Schlagwörter zu sprachlichen Phänomenen (z. B. `entrundung`, `k-anlaut`, `lenisierung`, `lexik`) |
| `notes` | nein | Kurze Erklärung für Lernende oder zur Herkunft/Grammatik |
| `source_name` | nein | Quellenangabe für CC BY-SA 4.0 Attribution |
| `source_url` | nein | Direkter Link zur Originalquelle (z. B. `sprachatlas.ch`, Wiktionary, Wikipedia) |
| `source_license` | nein | Lizenz der Ursprungsquelle (nur CC BY-SA 4.0-kompatibel) |
