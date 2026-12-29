# Bebbisch-MT Training & ONNX-Export (`ml/`)

[![ByT5 v3 in Colab öffnen](https://colab.research.google.com/assets/colab-badge.svg)](https://colab.research.google.com/github/bebbisch/bebbisch/blob/main/ml/Bebbisch_MT_v3_ByT5_080.ipynb)

## 0.9.0 · Daten für v4

Die [Satzwerkstatt](https://bebbisch.ch/trainieren/saetze) enthält 60 Aufträge in sechs Themen. Die Anweisungen sind keine Trainingspaare. Beiträge benötigen eigene Texte, Zustimmung zu CC BY-SA 4.0 und separate Trainingszustimmung. Unter [/admin/saetze](https://bebbisch.ch/admin/saetze) prüfen zwei Moderationskonten unabhängig. Ein Widerspruch braucht ein drittes Urteil. Ein Datenschutzveto sperrt sofort. Nach zwei positiven Urteilen ist ein separater Freigabeschritt nötig. Konto- und Browserkennungen verhindern offensichtliche Mehrfachprüfungen. Sie belegen keine Personenidentität. Bei anonymen Beiträgen ist die Eigenprüfung nur am selben Browser erkennbar.

```sh
mkdir -p .cache
curl -fsS https://bebbisch.ch/api/corpus -o .cache/pilot.json
npm run data:build-corpus -- --approved-export=.cache/pilot.json
python3 ml/train_byt5.py --dry-run
python3 ml/train_byt5.py --dry-run --no-style-transfer
```

Vor jedem Lauf einen frischen Export holen und den Hash festhalten. Leere Listen sind zulässig. `data/training/generated/stats.json` zeigt die übernommenen Pilot-IDs mit Thema, Familie, Split und Aufgaben. Bei Abweichungen zum Export die Lizenz-, Referenz-, Dubletten- und Qualitätsfilter prüfen. Keine fehlenden Zielprofile ergänzen. Dialektoriginale gehen nur in BS → DE, deutsche Originale nur in die beiden freigegebenen Profile. Gemeinsame Formen und Auftragsfamilien bleiben zusammen. Fünf alte Starterbeispiele ohne explizite Lizenz werden ausgeschlossen.

Der ByT5-Sampler rotiert je Quelle, Aufgabe und Gewicht. Die Längenprüfung berücksichtigt UTF-8, Präfix und Endtoken. Der beste Checkpoint wird nach dem ungewichteten Mittel der drei produktiven chrF-Werte gewählt. Stiltransfer wird separat gemessen. `run.json` dokumentiert bei echtem Training Konfiguration, Revision, Hashes, Paketversionen, Epochenplan und Auswahl. Mit `--revision` den Basisstand festlegen. Die 160 bekannten Fälle bleiben Regressionstests. Vor v4 die Pilotqualität prüfen (mindestens 48 von 60 freigegeben), unabhängige Entwicklungs- und Abschlusstests erheben und gegen v2 vergleichen.

## Historischer v3-Vergleich

**Stand 28. Dezember 2026** · [v3 im Vergleich mit v2](../docs/ByT5-v3-Vergleich.md). Das produktive Modell bleibt v2.

Das [Notebook für den v3-Kandidaten](Bebbisch_MT_v3_ByT5_080.ipynb) verwendet den öffentlichen Code und die Daten von `v0.8.0+build.2`. Eine GPU-Laufzeit wählen und die ersten beiden Codezellen ausführen. Die Laufzeit kann Recheneinheiten verbrauchen. Nach acht Epochen liegt das beste Modell in `ml/artifacts/v3/best`. Die Laufzeit ist temporär. Gewichte und Messdaten vor dem Trennen sichern.

Die dritte Codezelle prüft den Abschluss des Trainings und vergleicht die SHA-256-Prüfsummen des besten Checkpoints und des gespeicherten Modells. Anschliessend erstellt sie `bebbisch-v3-best-080.zip` mit Gewichten, Metadaten und Protokoll. Das Archiv enthält keine Optimiererzustände zur Fortsetzung des Trainings. Die Datei im Colab-Dateibereich herunterladen und die Prüfsumme mit `shasum -a 256 bebbisch-v3-best-080.zip` vergleichen.

Für den optionalen ONNX-Export und den Rohvergleich mit v2 in der vierten Codezelle `EXPORT_ONNX = True` setzen. Jeder Versuch verwendet einen neuen Ordner unter `ml/artifacts/v3/export-*`. So kann die vierte Zelle nach einem Exportfehler separat wiederholt werden. Das ZIP-Paket und die beiden Messdateien dort ebenfalls sichern. Das Notebook veröffentlicht keine Gewichte. Den Modellwechsel erst nach der unabhängigen Sprachprüfung entscheiden.

Das [frühere Vergleichsnotebook](Bebbisch_MT_Colab_Training.ipynb) untersucht zusätzlich Qwen3. Es verweist in der ersten Zelle noch auf einen historischen Entwicklungsbranch.

## Architektur-Duell (A/B-Benchmark)

| Kandidat | Basis-Modell | Lizenz | Trainingsmethode | Ziel-Format |
| :--- | :--- | :---: | :--- | :--- |
| **Kandidat 1** | `google/byt5-small` (300M) | Apache 2.0 | Byte-Level Seq2Seq (`train_byt5.py`) | ONNX INT8 (v3 rund 549 MB) |
| **Kandidat 2** | `Qwen/Qwen3-0.6B` (600M) | Apache 2.0 | LoRA SFT + GRPO/RLVR (`train_qwen3_grpo.py`) | ONNX Q4 (~350–450 MB) |

Beide Kandidaten werden objektiv auf dem identischen Held-Out-Eval-Set gemessen:
- [`data/eval/de-bs-golden.jsonl`](../data/eval/de-bs-golden.jsonl) (60 Sätze × Modern & Traditionell = 120 Fälle)
- [`data/eval/bs-de-golden.jsonl`](../data/eval/bs-de-golden.jsonl) (40 Sätze BS→DE)

---

## Schnellstart (GPU-Maschine / RunPod / Colab)

```bash
# 1. Python-Abhängigkeiten installieren
python3 -m venv .venv && source .venv/bin/activate
pip install -r ml/requirements.txt

# 2. Offene Trainingsdaten bauen (strikter Held-Out-Schutz, 0 % Leakage)
npm run data:build-corpus

# Optional vor Schritt 2 (für 10k–20k Sätze):
# npm run data:import:corpus:full
# TEACHER_API_URL=... TEACHER_API_KEY=... node scripts/build-training-corpus.mjs --backtranslate-wiki --limit=2000

# 3. Kandidat 1: ByT5-small trainieren & nach ONNX INT8 exportieren
python3 ml/train_byt5.py --epochs 8 --batch-size 16 --export-onnx

# 4. Kandidat 2: Qwen3-0.6B mit LoRA SFT + GRPO (dialectCheck + chrF Reward) trainieren & exportieren
python3 ml/train_qwen3_grpo.py --stage all --sft-epochs 4 --grpo-steps 300 --export-onnx

# 5. Objektiver A/B-Benchmark auf CPU
python3 ml/eval_local_onnx.py --model-dir ml/artifacts/bebbisch-byt5-small/onnx --arch byt5 --out ml/artifacts/eval-byt5.json
python3 ml/eval_local_onnx.py --model-dir ml/artifacts/bebbisch-qwen3-0.6b/onnx --arch causal --out ml/artifacts/eval-qwen3.json
python3 ml/eval_local_onnx.py --compare ml/artifacts/eval-byt5.json ml/artifacts/eval-qwen3.json

# 6. Gewinner (ByT5-small) als INT8-Paket für Transformers.js v4 / Cloudron / Browser verpacken
python3 ml/package_byt5_onnx.py --source-dir ml/artifacts/bebbisch-byt5-small/onnx --output-dir ml/artifacts/bebbisch-mt-v1-onnx
```

## Lokaler Trockentest (ohne GPU)

```bash
python3 -m unittest tests/test_ml_rewards.py -v
python3 ml/train_byt5.py --dry-run
python3 ml/train_qwen3_grpo.py --dry-run
```
