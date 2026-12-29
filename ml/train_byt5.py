#!/usr/bin/env python3
"""
Bebbisch.ch – Kandidat 1: Byte-Level Seq2Seq Fine-Tuning (google/byt5-small, Apache 2.0).

Warum ByT5-small für Basler Mundart?
  - Arbeitet auf UTF-8-Bytes (Zero-OOV, kein BPE-Zerhacken von Dialektwörtern wie «Häärdepfel», «hanis», «Santihanstryybel»)
  - Lernt zeichensystematische Basler Lautgesetze (Entrundung, k-Anlaut, Lenisierung) extrem dateneffizient
  - Ein kompaktes Modell (300M, ~200-300 MB in ONNX INT8) für DE↔BS (Modern & Traditionell) und Stil-Transfer
  - Reine Apache-2.0-Lizenzkette

Verwendung:
  # 1. Datensatz bauen:
  npm run data:build-corpus

  # 2. Dry-Run (prüft Daten & Pipeline ohne GPU/Download):
  python3 ml/train_byt5.py --dry-run

  # 3. Training + ONNX-INT8-Export (auf einzelner GPU, z. B. RTX 4090 / A100 / T4):
  python3 ml/train_byt5.py --epochs 8 --batch-size 16 --export-onnx
"""

from __future__ import annotations

import argparse
from collections import Counter, defaultdict
import hashlib
import importlib.metadata
import json
import math
from pathlib import Path
import random
import subprocess
import sys
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ml.rewards import check_bs_to_de_output, check_dialect_output, compute_chrf  # noqa: E402

DEFAULT_TRAIN = ROOT / "data/training/generated/byt5-train.jsonl"
DEFAULT_VAL = ROOT / "data/training/generated/byt5-val.jsonl"
DEFAULT_OUT = ROOT / "ml/artifacts/bebbisch-byt5-small"


def load_jsonl(path: Path) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    with path.open("r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


PRODUCT_TASKS = ("de2bs_modern", "de2bs_trad", "bs2de")


class EpochSampler:
    """Rotate through each source/task/weight stratum, with equal epoch sizes."""

    def __init__(self, rows, seed=42):
        groups = defaultdict(list)
        for i, row in enumerate(rows):
            weight = float(row.get("weight", 1))
            if not math.isfinite(weight) or weight < 0:
                raise ValueError(f"Invalid weight on row {i}")
            if weight:
                groups[row.get("source"), row["task"], weight].append(i)
        self.seed = seed
        self.epoch = 0
        self.groups = []
        rng = random.Random(seed)
        for (_, _, weight), indices in groups.items():
            rng.shuffle(indices)
            self.groups.append((indices, max(1, round(len(indices) * weight))))

    def __len__(self):
        return sum(count for _, count in self.groups)

    def set_epoch(self, epoch):
        self.epoch = epoch

    def __iter__(self):
        indices = []
        for group, count in self.groups:
            start = count * self.epoch
            indices.extend(group[i % len(group)] for i in range(start, start + count))
        random.Random(self.seed + self.epoch).shuffle(indices)
        return iter(indices)


def check_lengths(rows, source_limit, target_limit):
    # ByT5 uses UTF-8 bytes, including the task prefix, plus one EOS.
    for field, limit in (("input", source_limit), ("target", target_limit)):
        too_long = [r["id"] for r in rows if len(r[field].encode("utf-8")) + 1 > limit]
        if too_long:
            raise ValueError(f"{field}: {len(too_long)} over {limit} tokens, split at sentence boundaries: {too_long[:5]}")


def task_metrics(rows, scores):
    grouped = defaultdict(list)
    for row, score in zip(rows, scores, strict=True):
        grouped[row["task"]].append(score)
    means = {task: sum(values) / len(values) for task, values in grouped.items()}
    macro = sum(means[t] for t in PRODUCT_TASKS) / len(PRODUCT_TASKS)
    return {"chrf_product": round(macro, 4), **{"chrf_" + k: round(v, 4) for k, v in means.items()}}


def apply_sample_weighting(rows: list[dict[str, Any]], seed: int = 42) -> list[dict[str, Any]]:
    """
    Historical v3 baseline only. Deterministic weighted oversampling so curated verified phrases (weight > 1.0)
    carry higher weight relative to single-word imports and synthetic sentences (weight <= 1.0).
    """
    rng = random.Random(seed)
    expanded: list[dict[str, Any]] = []
    for r in rows:
        w = float(r.get("weight", 1.0))
        if w <= 1.0:
            copies = int(rng.random() < max(0, w))
        else:
            copies = int(math.floor(w))
            frac = w - math.floor(w)
            if frac > 0 and rng.random() < frac:
                copies += 1
        for _ in range(copies):
            expanded.append(r)
    rng.shuffle(expanded)
    return expanded


def export_byt5_to_onnx(model_dir: Path, onnx_dir: Path, quantize_int8: bool = True) -> None:
    """Exports the trained ByT5 checkpoint to ONNX (+ optional dynamic INT8 quantization)."""
    from optimum.onnxruntime import ORTModelForSeq2SeqLM
    from transformers import AutoTokenizer

    onnx_dir.mkdir(parents=True, exist_ok=True)
    print(f"[ONNX] Exportiere ByT5 aus {model_dir} nach {onnx_dir} ...")
    tokenizer = AutoTokenizer.from_pretrained(str(model_dir))
    ort_model = ORTModelForSeq2SeqLM.from_pretrained(str(model_dir), export=True)
    ort_model.save_pretrained(str(onnx_dir))
    tokenizer.save_pretrained(str(onnx_dir))

    if quantize_int8:
        from onnxruntime.quantization import QuantType, quantize_dynamic

        onnx_files = sorted(onnx_dir.glob("*.onnx"))
        for src in onnx_files:
            if src.name.endswith("_quantized.onnx"):
                continue
            dst = onnx_dir / f"{src.stem}_quantized.onnx"
            print(f"[ONNX] Quantisiere {src.name} -> {dst.name} (INT8)...")
            quantize_dynamic(
                model_input=str(src),
                model_output=str(dst),
                weight_type=QuantType.QUInt8,
            )
        print(f"[ONNX] Fertig! Bereit für Transformers.js v4 & onnxruntime-node in {onnx_dir}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Fine-tune google/byt5-small for Bebbisch.ch (DE <-> BS)")
    parser.add_argument("--base-model", default="google/byt5-small", help="Base Hugging Face model (Apache 2.0)")
    parser.add_argument("--train-file", type=Path, default=DEFAULT_TRAIN)
    parser.add_argument("--val-file", type=Path, default=DEFAULT_VAL)
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUT)
    parser.add_argument("--epochs", type=float, default=8.0)
    parser.add_argument("--batch-size", type=int, default=16)
    parser.add_argument("--grad-accum", type=int, default=2)
    parser.add_argument("--lr", type=float, default=3e-4)
    parser.add_argument("--max-source-len", type=int, default=320)
    parser.add_argument("--max-target-len", type=int, default=320)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--export-onnx", action="store_true", help="Export trained model to ONNX INT8")
    parser.add_argument("--no-quantize", action="store_true", help="Skip INT8 quantization during ONNX export")
    parser.add_argument("--dry-run", action="store_true", help="Validate datasets & config without GPU training")
    parser.add_argument("--no-style-transfer", action="store_true", help="Train only the three translation tasks")
    parser.add_argument("--revision", help="Hugging Face base model revision")
    args = parser.parse_args()

    if not args.train_file.exists() or not args.val_file.exists():
        raise SystemExit(
            f"Trainingsdaten nicht gefunden ({args.train_file}). Bitte zuerst `npm run data:build-corpus` ausführen."
        )

    raw_train = load_jsonl(args.train_file)
    val_rows = load_jsonl(args.val_file)
    if args.no_style_transfer:
        raw_train = [r for r in raw_train if r["task"] in PRODUCT_TASKS]
        val_rows = [r for r in val_rows if r["task"] in PRODUCT_TASKS]
    check_lengths(raw_train + val_rows, args.max_source_len, args.max_target_len)
    if set(PRODUCT_TASKS) - {r["task"] for r in val_rows}:
        raise SystemExit("Validierung benötigt alle drei Übersetzungsaufgaben.")
    sampler = EpochSampler(raw_train, args.seed)
    if not len(sampler) or args.epochs <= 0:
        raise SystemExit("Keine Trainingsbeispiele oder Epochen.")
    seen = set()
    epochs = []
    for epoch in range(math.ceil(args.epochs)):
        sampler.set_epoch(epoch)
        indices = list(sampler)
        seen.update(indices)
        sample = [raw_train[i] for i in indices]
        epochs.append({
            "epoch": epoch + 1, "covered_rows": len(seen),
            "tasks": dict(Counter(r["task"] for r in sample)),
            "sources": dict(Counter(r["source"] for r in sample)),
            "input_words": dict(Counter(len(r["input"].split()) - 1 for r in sample)),
            "target_bytes": sum(len(r["target"].encode("utf-8")) for r in sample),
        })
    sampler.set_epoch(0)
    train_rows = [raw_train[i] for i in sampler]
    print("[ByT5] Geplante Abdeckung pro voller Epoche:", [e["covered_rows"] for e in epochs])
    print("[ByT5] Zielbytes pro Epoche:", [e["target_bytes"] for e in epochs])
    counts = Counter(row.get("source", "unknown") for row in train_rows)
    print("Effektive Mischung:", {k: (n, round(n / len(train_rows), 4)) for k, n in counts.items()})

    task_counts: dict[str, int] = {}
    for r in train_rows:
        t = str(r.get("task", "unknown"))
        task_counts[t] = task_counts.get(t, 0) + 1

    print(f"[ByT5] Basis-Modell:   {args.base_model}")
    print(f"[ByT5] Train-Samples:  {len(raw_train)} roh -> {len(train_rows)} gewichtet")
    print(f"[ByT5] Val-Samples:    {len(val_rows)}")
    print(f"[ByT5] Tasks (Train):  {task_counts}")

    if args.dry_run:
        sample = train_rows[0]
        print(f"[ByT5] Beispiel-Eintrag: {json.dumps(sample, ensure_ascii=False)}")
        print("[ByT5] Dry-Run erfolgreich abgeschlossen.")
        return

    import numpy as np
    import torch
    from datasets import Dataset
    from transformers import (
        AutoModelForSeq2SeqLM,
        AutoTokenizer,
        DataCollatorForSeq2Seq,
        Seq2SeqTrainer,
        Seq2SeqTrainingArguments,
    )

    model = AutoModelForSeq2SeqLM.from_pretrained(args.base_model, revision=args.revision)
    revision = getattr(model.config, "_commit_hash", None) or args.revision
    tokenizer = AutoTokenizer.from_pretrained(args.base_model, revision=revision)

    manifest = {
        "options": vars(args), "revision": revision, "epochs": epochs,
        "sha256": {str(p): hashlib.sha256(p.read_bytes()).hexdigest()
                   for p in (args.train_file, args.val_file, Path(__file__), ROOT / "ml/rewards.py")},
        "packages": {p: importlib.metadata.version(p)
                     for p in ("torch", "datasets", "accelerate", "transformers")},
    }
    args.output_dir.mkdir(parents=True, exist_ok=True)
    manifest_file = args.output_dir / "run.json"
    manifest_file.write_text(json.dumps(manifest, default=str, indent=2), encoding="utf-8")

    train_ds = Dataset.from_list(raw_train)
    val_ds = Dataset.from_list(val_rows)

    def preprocess(batch: dict[str, list[Any]]) -> dict[str, Any]:
        model_inputs = tokenizer(
            batch["input"],
            max_length=args.max_source_len,
            truncation=True,
        )
        labels = tokenizer(
            text_target=batch["target"],
            max_length=args.max_target_len,
            truncation=True,
        )
        model_inputs["labels"] = labels["input_ids"]
        return model_inputs

    tokenized_train = train_ds.map(preprocess, batched=True, remove_columns=train_ds.column_names)
    tokenized_val = val_ds.map(preprocess, batched=True, remove_columns=val_ds.column_names)

    def compute_metrics(eval_preds: tuple[Any, Any]) -> dict[str, float]:
        preds, labels = eval_preds
        if isinstance(preds, tuple):
            preds = preds[0]
        preds = np.where(preds != -100, preds, tokenizer.pad_token_id)
        labels = np.where(labels != -100, labels, tokenizer.pad_token_id)
        decoded_preds = [p.strip() for p in tokenizer.batch_decode(preds, skip_special_tokens=True)]
        decoded_labels = [l.strip() for l in tokenizer.batch_decode(labels, skip_special_tokens=True)]

        chrf_scores: list[float] = []
        forbidden_hits = 0
        for pred, ref, row in zip(decoded_preds, decoded_labels, val_rows):
            chrf_scores.append(compute_chrf(pred, ref))
            task = row.get("task", "")
            raw_in = str(row.get("input", ""))
            src = raw_in.split(" ", 1)[1] if " " in raw_in else raw_in
            if task == "de2bs_modern":
                forbidden_hits += len(check_dialect_output(pred, "modern", src).violations)
            elif task == "de2bs_trad":
                forbidden_hits += len(check_dialect_output(pred, "traditional", src).violations)
            elif task == "bs2de":
                forbidden_hits += len(check_bs_to_de_output(pred).violations)

        avg_chrf = round(sum(chrf_scores) / max(1, len(chrf_scores)), 2)
        return {
            "chrf": avg_chrf,
            **task_metrics(val_rows, chrf_scores),
            "forbidden_hits": float(forbidden_hits),
        }

    # T5/ByT5 models overflow in fp16 (NaN loss); use bf16 on L4/A100/RTX30xx+ and safe fp32 on T4
    use_bf16 = torch.cuda.is_available() and torch.cuda.is_bf16_supported()
    use_fp16 = False

    training_args = Seq2SeqTrainingArguments(
        output_dir=str(args.output_dir),
        eval_strategy="epoch",
        save_strategy="epoch",
        learning_rate=args.lr,
        per_device_train_batch_size=args.batch_size,
        per_device_eval_batch_size=args.batch_size,
        gradient_accumulation_steps=args.grad_accum,
        num_train_epochs=args.epochs,
        weight_decay=0.01,
        warmup_ratio=0.06,
        predict_with_generate=True,
        generation_max_length=args.max_target_len,
        load_best_model_at_end=True,
        metric_for_best_model="chrf_product",
        greater_is_better=True,
        save_total_limit=2,
        bf16=use_bf16,
        fp16=use_fp16,
        logging_steps=50,
        seed=args.seed,
        report_to="none",
    )

    class CoverageTrainer(Seq2SeqTrainer):
        def _get_train_sampler(self, train_dataset=None):
            # Accelerate forwards DataLoader.set_epoch to the batch sampler's sampler.
            return sampler

    trainer = CoverageTrainer(
        model=model,
        args=training_args,
        train_dataset=tokenized_train,
        eval_dataset=tokenized_val,
        processing_class=tokenizer,
        data_collator=DataCollatorForSeq2Seq(tokenizer, model=model),
        compute_metrics=compute_metrics,
    )

    trainer.train()
    manifest.update(steps=trainer.state.global_step, best=trainer.state.best_model_checkpoint,
                    best_chrf_product=trainer.state.best_metric)
    manifest_file.write_text(json.dumps(manifest, default=str, indent=2), encoding="utf-8")
    best_dir = args.output_dir / "best"
    trainer.save_model(str(best_dir))
    tokenizer.save_pretrained(str(best_dir))
    print(f"[ByT5] Bestes Modell gespeichert unter: {best_dir}")

    if args.export_onnx:
        export_byt5_to_onnx(best_dir, args.output_dir / "onnx", quantize_int8=not args.no_quantize)


if __name__ == "__main__":
    main()
