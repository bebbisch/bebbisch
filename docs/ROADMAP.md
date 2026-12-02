# Roadmap – Bebbisch.ch

Diese Roadmap beschreibt die geplanten Ausbaustufen des Projekts. Sie ist offen für Ideen und Diskussionen aus der Community.

---

## Phase 1: Fundament & MVP (Text-Übersetzer + Community)

**Ziel:** Eine funktionierende Web-App auf `bebbisch.ch`, die sofort Mehrwert bietet und erste Community-Beiträge sammelt.

- [ ] Datenmodell für parallele Sätze (`DE` ↔ `Modernes Baslerdütsch` ↔ `Traditionelles Baseldytsch`)
- [ ] Basis-Übersetzung mit offenem Basis-LLM (z. B. Apertus) + Community-Glossar & Stilregeln (RAG / Prompting)
- [ ] Web-Oberfläche mit Modus-Umschalter (*Modern* / *Traditionell*) und optionalen Grammatik-Hinweisen
- [ ] Community-Funktionen: Bewerten (Up-/Downvote), Gegenvorschläge einreichen, Varianten markieren
- [ ] Öffentlicher Export der geprüften Sprachdaten (JSONL / Hugging Face Dataset)

---

## Phase 2: Eigener Datensatz & Open-Source-Fine-Tuning

**Ziel:** Höhere Authentizität, tiefere Betriebskosten und Unabhängigkeit von proprietären Modellen.

- [ ] Kuratierung von mehreren tausend geprüften Satzpaaren + idiomatischen Redewendungen
- [ ] Benchmark-Testset für Basler Mundart (Modern vs. Traditionell)
- [ ] Fine-Tuning (LoRA/QLoRA) eines offenen Sprachmodells auf unseren Community-Daten
- [ ] Veröffentlichung der Modellgewichte & Evaluierungen auf GitHub / Hugging Face

---

## Phase 3: Sprachmodelle – Speech-to-Text (STT) & Text-to-Speech (TTS)

**Ziel:** Basler Mundart nicht nur lesen und schreiben, sondern auch sprechen und verstehen.

- [ ] Community-Aufnahmefunktion (*„Sprich diesen Satz ein“*) mit expliziter CC0 / CC BY-SA Freigabe und Qualitäts-Review (inspiriert von Mozilla Common Voice)
- [ ] Integration / Fine-Tuning offener STT-Modelle (z. B. Whisper mit bestehenden offenen Schweizerdeutsch-Datensätzen + Basler Fokus)
- [ ] Training offener Basler TTS-Stimmen (z. B. Piper / VITS / Flow-Matching-TTS) für modernes Baslerdütsch und traditionelles Baseldytsch
