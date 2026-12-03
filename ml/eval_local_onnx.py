#!/usr/bin/env python3
"""
Bebbisch.ch – Objektiver A/B-Benchmark für eigene lokale ONNX-Modelle (ByT5 vs. Qwen3-0.6B).

Evaluiert ein lokal exportiertes ONNX-Modell direkt auf CPU gegen:
  - data/eval/de-bs-golden.jsonl (60 Sätze × Modern + Traditionell = 120 Fälle)
  - data/eval/bs-de-golden.jsonl (40 Sätze BS→DE)

Misst objektiv:
  - Exakt-Treffer (%)
  - Mittlerer chrF-Score (Popović 2015)
  - Verbotene Dialekt-/Helvetismus-Verstösse (via ml/rewards.py)
  - CPU-Latenz (Median & p95 in ms/Satz)
  - ONNX-Dateigrösse (MB)

Verwendung:
  python3 ml/eval_local_onnx.py --model-dir ml/artifacts/bebbisch-byt5-small/onnx --arch byt5 --out ml/artifacts/eval-byt5.json
  python3 ml/eval_local_onnx.py --model-dir ml/artifacts/bebbisch-qwen3-0.6b/onnx --arch causal --out ml/artifacts/eval-qwen3.json
  python3 ml/eval_local_onnx.py --compare ml/artifacts/eval-byt5.json ml/artifacts/eval-qwen3.json
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import statistics
import sys
import time
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ml.rewards import (  # noqa: E402
    best_chrf,
    check_bs_to_de_output,
    check_dialect_output,
    is_exact_match,
)

DEFAULT_DE_BS = ROOT / "data/eval/de-bs-golden.jsonl"
DEFAULT_BS_DE = ROOT / "data/eval/bs-de-golden.jsonl"

COMPACT_SYSTEM_PROMPT = (
    "Du bist Bebbisch-MT, der Basler Mundart-Übersetzer. "
    "Antworte ausschliesslich mit der präzisen Übersetzung ohne Erklärungen."
)


def load_jsonl(path: Path) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    with path.open("r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def measure_dir_mb(model_dir: Path) -> float:
    total_bytes = sum(p.stat().st_size for p in model_dir.rglob("*") if p.is_file())
    return round(total_bytes / (1024 * 1024), 1)


def summarize_records(records: list[dict[str, Any]]) -> dict[str, Any]:
    total = len(records)
    if total == 0:
        return {
            "cases": 0,
            "exactMatchRate": 0.0,
            "avgChrF": 0.0,
            "totalForbiddenHits": 0,
            "medianMs": 0.0,
            "p95Ms": 0.0,
        }
    latencies = sorted(r["latencyMs"] for r in records)
    p95_idx = min(total - 1, int(total * 0.95))
    return {
        "cases": total,
        "exactMatchRate": round(100.0 * sum(1 for r in records if r["exactMatch"]) / total, 2),
        "avgChrF": round(sum(r["chrF"] for r in records) / total, 2),
        "totalForbiddenHits": sum(len(r["violations"]) for r in records),
        "medianMs": round(statistics.median(latencies), 1),
        "p95Ms": round(latencies[p95_idx], 1),
    }


def compare_reports(path_a: Path, path_b: Path) -> None:
    rep_a = json.loads(path_a.read_text(encoding="utf-8"))
    rep_b = json.loads(path_b.read_text(encoding="utf-8"))

    name_a = f"{rep_a.get('arch', 'A')} ({path_a.stem})"
    name_b = f"{rep_b.get('arch', 'B')} ({path_b.stem})"
    ov_a = rep_a["overall"]
    ov_b = rep_b["overall"]

    print(f"\nA/B-Vergleich: {name_a}  vs.  {name_b}")
    print("─" * 84)
    print(f"{'Metrik':<24} {name_a:>26} {name_b:>26}")
    print("─" * 84)
    rows = [
        ("chrF Ø (höher=besser)", f"{ov_a['avgChrF']:.2f}", f"{ov_b['avgChrF']:.2f}"),
        ("Exakt % (höher=besser)", f"{ov_a['exactMatchRate']:.1f}%", f"{ov_b['exactMatchRate']:.1f}%"),
        ("Verbotene Formen (0=opt)", str(ov_a["totalForbiddenHits"]), str(ov_b["totalForbiddenHits"])),
        ("CPU Median Latenz", f"{ov_a['medianMs']:.1f} ms", f"{ov_b['medianMs']:.1f} ms"),
        ("CPU p95 Latenz", f"{ov_a['p95Ms']:.1f} ms", f"{ov_b['p95Ms']:.1f} ms"),
        ("ONNX Grösse", f"{rep_a.get('sizeMb', 0):.1f} MB", f"{rep_b.get('sizeMb', 0):.1f} MB"),
    ]
    for label, va, vb in rows:
        print(f"{label:<24} {va:>26} {vb:>26}")
    print("─" * 84)


def run_benchmark(args: argparse.Namespace) -> None:
    from optimum.onnxruntime import ORTModelForCausalLM, ORTModelForSeq2SeqLM
    from transformers import AutoTokenizer

    model_dir: Path = args.model_dir
    if not model_dir.exists():
        raise SystemExit(f"ONNX-Modellverzeichnis nicht gefunden: {model_dir}")

    print(f"[Eval] Lade {args.arch.upper()} ONNX-Modell auf CPU aus {model_dir} ...")
    tokenizer = AutoTokenizer.from_pretrained(str(model_dir))
    if args.arch == "byt5":
        model = ORTModelForSeq2SeqLM.from_pretrained(str(model_dir), provider="CPUExecutionProvider")
    else:
        model = ORTModelForCausalLM.from_pretrained(str(model_dir), provider="CPUExecutionProvider")
        if tokenizer.pad_token is None:
            tokenizer.pad_token = tokenizer.eos_token

    def translate_one(text: str, direction: str, style: str) -> tuple[str, float]:
        t0 = time.perf_counter()
        if args.arch == "byt5":
            prefix = "<bs2de>" if direction == "bs-to-de" else ("<de2bs_trad>" if style == "traditional" else "<de2bs_mod>")
            inputs = tokenizer(f"{prefix} {text}", return_tensors="pt", truncation=True, max_length=320)
            out_ids = model.generate(**inputs, max_new_tokens=220, num_beams=args.beams)
            out_text = tokenizer.decode(out_ids[0], skip_special_tokens=True).strip()
        else:
            tag = "[BS→DE]" if direction == "bs-to-de" else ("[DE→BS:trad]" if style == "traditional" else "[DE→BS:mod]")
            messages = [
                {"role": "system", "content": COMPACT_SYSTEM_PROMPT},
                {"role": "user", "content": f"{tag} {text}"},
            ]
            try:
                prompt = tokenizer.apply_chat_template(
                    messages, tokenize=False, add_generation_prompt=True, enable_thinking=False
                )
            except TypeError:
                prompt = tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)
            inputs = tokenizer(prompt, return_tensors="pt")
            prompt_len = inputs["input_ids"].shape[1]
            out_ids = model.generate(
                **inputs,
                max_new_tokens=128,
                do_sample=False,
                pad_token_id=tokenizer.pad_token_id,
            )
            out_text = tokenizer.decode(out_ids[0][prompt_len:], skip_special_tokens=True).strip()

        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        return out_text, elapsed_ms

    records: list[dict[str, Any]] = []

    # 1. DE -> BS (Modern & Traditional)
    de_bs_rows = load_jsonl(args.de_bs_file)
    for item in de_bs_rows:
        for style in ("modern", "traditional"):
            primary = item["bs_traditional"] if style == "traditional" else item["bs_modern"]
            variants = (
                item.get("variants", {}).get("bs_traditional", [])
                if style == "traditional"
                else item.get("variants", {}).get("bs_modern", [])
            )
            refs = [primary, *variants]
            actual, ms = translate_one(item["de"], "de-to-bs", style)
            chk = check_dialect_output(actual, style, item["de"])
            records.append(
                {
                    "id": item["id"],
                    "bucket": f"de→bs:{style}",
                    "source": item["de"],
                    "expected": primary,
                    "actual": actual,
                    "exactMatch": is_exact_match(actual, refs),
                    "chrF": best_chrf(actual, refs),
                    "violations": [v.hint for v in chk.violations],
                    "latencyMs": round(ms, 1),
                }
            )

    # 2. BS -> DE
    bs_de_rows = load_jsonl(args.bs_de_file)
    for item in bs_de_rows:
        refs = [item["de"], *item.get("variants", {}).get("de", [])]
        style = item.get("bs_style", "modern")
        actual, ms = translate_one(item["bs"], "bs-to-de", style)
        chk = check_bs_to_de_output(actual)
        records.append(
            {
                "id": item["id"],
                "bucket": "bs→de",
                "source": item["bs"],
                "expected": item["de"],
                "actual": actual,
                "exactMatch": is_exact_match(actual, refs),
                "chrF": best_chrf(actual, refs),
                "violations": [v.hint for v in chk.violations],
                "latencyMs": round(ms, 1),
            }
        )

    buckets = ["de→bs:modern", "de→bs:traditional", "bs→de"]
    by_bucket = {b: summarize_records([r for r in records if r["bucket"] == b]) for b in buckets}
    overall = summarize_records(records)
    size_mb = measure_dir_mb(model_dir)

    print(f"\nBenchmark-Ergebnis ({args.arch.upper()}, {size_mb:.1f} MB ONNX auf CPU):")
    print("─" * 88)
    print(f"{'Modus':<18} {'Fälle':>6} {'Exakt %':>10} {'chrF Ø':>10} {'Verboten':>10} {'Med ms':>10} {'p95 ms':>10}")
    print("─" * 88)
    for b in buckets:
        m = by_bucket[b]
        print(
            f"{b:<18} {m['cases']:>6} {m['exactMatchRate']:>9.1f}% {m['avgChrF']:>10.2f} "
            f"{m['totalForbiddenHits']:>10} {m['medianMs']:>10.1f} {m['p95Ms']:>10.1f}"
        )
    print("─" * 88)
    print(
        f"{'GESAMT':<18} {overall['cases']:>6} {overall['exactMatchRate']:>9.1f}% {overall['avgChrF']:>10.2f} "
        f"{overall['totalForbiddenHits']:>10} {overall['medianMs']:>10.1f} {overall['p95Ms']:>10.1f}"
    )
    print("─" * 88)

    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        report = {
            "arch": args.arch,
            "modelDir": str(model_dir),
            "sizeMb": size_mb,
            "overall": overall,
            "byBucket": by_bucket,
            "results": records,
        }
        args.out.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"[Eval] Bericht gespeichert unter: {args.out}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Benchmark local Bebbisch ONNX models (ByT5 vs Qwen3)")
    parser.add_argument("--model-dir", type=Path, help="Directory with exported ONNX model + tokenizer")
    parser.add_argument("--arch", choices=["byt5", "causal"], default="byt5")
    parser.add_argument("--de-bs-file", type=Path, default=DEFAULT_DE_BS)
    parser.add_argument("--bs-de-file", type=Path, default=DEFAULT_BS_DE)
    parser.add_argument("--beams", type=int, default=2, help="Beam size for ByT5 decoding")
    parser.add_argument("--out", type=Path, help="Optional JSON report output path")
    parser.add_argument("--compare", nargs=2, type=Path, metavar=("REPORT_A", "REPORT_B"))
    args = parser.parse_args()

    if args.compare:
        compare_reports(args.compare[0], args.compare[1])
        return
    if not args.model_dir:
        parser.error("Bitte --model-dir oder --compare angeben.")
    run_benchmark(args)


if __name__ == "__main__":
    main()
