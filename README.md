# Bebbisch.ch

**Der offene Community-Übersetzer für modernes Baseldütsch und traditionelles Baseldytsch.**  
Open Source — von allen, für alle.

[![License: MIT](https://img.shields.io/badge/Code_License-MIT-blue.svg)](LICENSE)
[![Data License: CC BY-SA 4.0](https://img.shields.io/badge/Data_License-CC_BY--SA_4.0-lightgrey.svg)](DATA_LICENSE.md)

---

## Idee & Vision

`bebbisch.ch` baut eine freie, gemeinschaftlich gepflegte Plattform rund um die Basler Mundart:

- **Übersetzen (DE ↔ BS):** Hochdeutsch in Basler Mundart und umgekehrt.
- **Zwei Sprachformen bewusst getrennt:**
  - **Modernes Baseldütsch** – die heute im Alltag gesprochene Sprache in und um Basel.
  - **Traditionelles Baseldytsch** – klassische Lautung (z. B. Entrundung *dytsch/hyt*, niederalemannisches *k-* wie *Kind/Kunnsch*), traditioneller Wortschatz und Grammatik.
- **Community-Qualität:** Übersetzungen bewerten, Alternativen vorschlagen, Schreibweisen und grammatikalische Feinheiten diskutieren.
- **Offener Datensatz & Sprachmodelle:** Langfristiger Aufbau eines rechtssicheren, offenen Korpus (Text & später Audio) als Grundlage für freie KI-Modelle (**Übersetzung**, **Speech-to-Text** und **Text-to-Speech** in Basler Mundart).

> **English summary:** *Bebbisch.ch* is an open-source, community-driven translator and open dataset project for Basel German (distinguishing modern *Baseldütsch* and traditional *Baseldytsch*), aiming to support high-quality dialect translation and future open speech models (STT/TTS).

---

## Qualität und Abnahme

[Änderungen, Messergebnisse und Testanleitung](docs/Umsetzung-und-Abnahme.md) · [Prüfbericht vom 28. Dezember 2026](docs/Bebbisch-Pruefbericht-2026-12-28.html)

## Schnellstart (Lokal & Cloudron)

### Lokal entwickeln
```bash
# Optional: PostgreSQL lokal starten (ohne DB läuft ein In-Memory-Demo-Modus)
docker compose up -d

npm install
npm run dev
```

### Auf Cloudron als Community App installieren (inkl. Auto-Updates)
Im Cloudron Dashboard unter **Add custom app → Community app** folgende URL einfügen:
```text
https://raw.githubusercontent.com/bebbisch/bebbisch/main/CloudronVersions.json
```
Ausführliche Anleitung inkl. optionaler Server-KI (z. B. Apertus): [`docs/CLOUDRON.md`](docs/CLOUDRON.md).

---

## Projektstruktur

```text
bebbisch/
├── src/
│   ├── routes/                # SvelteKit UI & REST-API (/api/translate, /api/entries, /api/export, /api/health)
│   └── lib/
│       ├── browser/           # Lokaler WebGPU/WASM Übersetzer (Transformers.js Web Worker)
│       └── server/            # PostgreSQL (Drizzle ORM) & hybrider Server-Übersetzer
├── CloudronManifest.json      # Cloudron App-Definition (PostgreSQL + Localstorage)
├── CloudronVersions.json      # Cloudron Community-App-Katalog für Auto-Updates
├── Dockerfile & start.sh      # Cloudron-konformer Container-Start
├── docs/
│   ├── CLOUDRON.md            # Schritt-für-Schritt-Anleitung für Cloudron
│   └── ROADMAP.md             # Geplante Phasen (MVP → Fine-Tuning → STT/TTS)
├── data/
│   ├── README.md              # Datenformat & Qualitätsrichtlinien
│   ├── SOURCES.md             # Offene Quellen & CC BY-SA 4.0 Pflichtangaben
│   ├── core-phrases.json      # 100 kuratierte Alltagssätze & Redewendungen (Modern & Traditionell)
│   ├── core-glossary.json     # 172 kuratierte Basler Kernvokabeln für Glossar & RAG
│   ├── expanded-verbs.json    # 112 Basler Verben, Partizipien, Modalverben & Konjunktiv (Community)
│   ├── expanded-vocabulary.json # 140 Alltagsbegriffe, Quartiere, Zeiten & Zahlen (Community)
│   ├── expanded-phrases.json  # 80 thematische Alltagssätze für RAG & Wörterbuch (Community)
│   ├── eval/
│   │   └── de-bs-golden.jsonl # 60 DE→BS-Testsätze für Regressionstests (npm run eval)
│   ├── examples/
│   │   └── starter-phrases.json # Starter-Beispiele
│   └── imported/
│       └── open-sources.json  # Automatischer Import (SDS Basel, BS/BL-Ortsnamen, Wiktionary, Idiotikon)
├── scripts/
│   ├── import-open-sources.mjs # Reproduzierbarer Importer für freie CC BY-SA 4.0 Quellen
│   └── eval-de-bs.mjs         # Regressionstest-Runner (verbotene Formen, Exakt-Treffer, chrF)
└── .github/
    ├── workflows/release.yml  # CI & automatische ghcr.io + Cloudron-Releases
    └── ISSUE_TEMPLATE/        # Vorlagen für Begriffe & Features
```

---

## Roadmap (Kurzfassung)

1. **Phase 1 – Fundament & MVP:** Community-Glossar, Web-App für DE ↔ BS mit Umschalter (*Modern* / *Traditionell*), Bewertungs- & Vorschlagsfunktion.
2. **Phase 2 – Offener Datensatz & KI-Fine-Tuning:** Kuratierte Satzpaare unter freier Lizenz (`CC BY-SA 4.0`) zum Fine-Tuning offener Modelle (z. B. auf Basis von Apertus).
3. **Phase 3 – Stimme (STT & TTS):** Community-Audioaufnahmen (*„Sprich diesen Satz ein“*) für offene Basler Spracherkennung und Sprachsynthese.

Details findest du in [`docs/ROADMAP.md`](docs/ROADMAP.md).

---

## Mitmachen

Das Projekt steht ganz am Anfang — jede Hilfe ist willkommen!

- **Mundart & Sprache:** Neue Sätze, Begriffe oder Korrekturen über [GitHub Issues](https://github.com/bebbisch/bebbisch/issues) einreichen.
- **Entwicklung & Design:** Web-App, Backend, Daten-Pipelines, UI/UX oder NLP/ML.
- **Kultur & Linguistik:** Feedback zu Grammatikregeln und den Unterschieden zwischen traditionellem Baseldytsch und modernem Baseldütsch.

Lies vor deinem ersten Beitrag kurz [`CONTRIBUTING.md`](CONTRIBUTING.md).

---

## Urheberrecht & Datenethik

Alle Sprachdaten in diesem Projekt entstehen **eigenständig durch die Community** oder stammen aus nachweislich freien, kompatibel lizenzierten Quellen.  
Urheberrechtlich geschützte Wörterbücher und Verlagswerke (wie das *Baseldeutsch-Wörterbuch* oder das *Neue Baseldeutsch Wörterbuch*) werden **nicht** kopiert, gescrapt oder übernommen.

---

## Lizenz

- **Quellcode:** [MIT-Lizenz](LICENSE)
- **Community-Sprachdaten (`data/`):** [CC BY-SA 4.0](DATA_LICENSE.md)
