# Bebbisch.ch

**Der offene Community-Übersetzer für modernes Baslerdütsch und traditionelles Baseldytsch.**  
Open Source — von allen, für alle.

[![License: MIT](https://img.shields.io/badge/Code_License-MIT-blue.svg)](LICENSE)
[![Data License: CC BY-SA 4.0](https://img.shields.io/badge/Data_License-CC_BY--SA_4.0-lightgrey.svg)](DATA_LICENSE.md)

---

## Idee & Vision

`bebbisch.ch` baut eine freie, gemeinschaftlich gepflegte Plattform rund um die Basler Mundart:

- **Übersetzen (DE ↔ BS):** Hochdeutsch in Basler Mundart und umgekehrt.
- **Zwei Sprachformen bewusst getrennt:**
  - **Modernes Baslerdütsch** – die heute im Alltag gesprochene Sprache in und um Basel.
  - **Traditionelles Baseldytsch** – klassische Lautung (z. B. Entrundung *dytsch/hyt*, niederalemannisches *k-* wie *Kind/Kunnsch*), traditioneller Wortschatz und Grammatik.
- **Community-Qualität:** Übersetzungen bewerten, Alternativen vorschlagen, Schreibweisen und grammatikalische Feinheiten diskutieren.
- **Offener Datensatz & Sprachmodelle:** Langfristiger Aufbau eines rechtssicheren, offenen Korpus (Text & später Audio) als Grundlage für freie KI-Modelle (**Übersetzung**, **Speech-to-Text** und **Text-to-Speech** in Basler Mundart).

> **English summary:** *Bebbisch.ch* is an open-source, community-driven translator and open dataset project for Basel German (distinguishing modern *Baslerdütsch* and traditional *Baseldytsch*), aiming to support high-quality dialect translation and future open speech models (STT/TTS).

---

## Projektstruktur

```text
bebbisch/
├── README.md                  # Projektübersicht & Vision
├── CONTRIBUTING.md            # Leitfaden zum Mitmachen (Code & Mundart)
├── CODE_OF_CONDUCT.md         # Verhaltenskodex für unsere Community
├── LICENSE                    # MIT-Lizenz für Quellcode
├── DATA_LICENSE.md            # CC BY-SA 4.0 Hinweise für Sprachdaten
├── docs/
│   └── ROADMAP.md             # Geplante Phasen (MVP → Fine-Tuning → STT/TTS)
├── data/
│   ├── README.md              # Datenformat & Qualitätsrichtlinien
│   └── examples/
│       └── starter-phrases.json # Beispiel-Struktur für parallele Sätze
└── .github/
    └── ISSUE_TEMPLATE/        # Vorlagen für Begriffe, Korrekturen & Features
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
- **Kultur & Linguistik:** Feedback zu Grammatikregeln und den Unterschieden zwischen traditionellem Baseldytsch und modernem Baslerdütsch.

Lies vor deinem ersten Beitrag kurz [`CONTRIBUTING.md`](CONTRIBUTING.md).

---

## Urheberrecht & Datenethik

Alle Sprachdaten in diesem Projekt entstehen **eigenständig durch die Community** oder stammen aus nachweislich freien, kompatibel lizenzierten Quellen.  
Urheberrechtlich geschützte Wörterbücher und Verlagswerke (wie das *Baseldeutsch-Wörterbuch* oder das *Neue Baseldeutsch Wörterbuch*) werden **nicht** kopiert, gescrapt oder übernommen.

---

## Lizenz

- **Quellcode:** [MIT-Lizenz](LICENSE)
- **Community-Sprachdaten (`data/`):** [CC BY-SA 4.0](DATA_LICENSE.md)
