#!/usr/bin/env python3
"""
Bebbisch.ch – Packaging-Skript für das Gewinner-Modell (ByT5-small ONNX INT8)
im exakten Transformers.js v4 / Hugging Face Hub Layout:

  <output_dir>/
    config.json
    generation_config.json
    tokenizer_config.json
    special_tokens_map.json
    README.md
    onnx/
      encoder_model_quantized.onnx
      decoder_model_merged_quantized.onnx

Vorteile:
  - Entfernt doppelte unquantisierte FP32-Dateien (~1.8 GB -> ~300-350 MB INT8)
  - Führt decoder_model.onnx + decoder_with_past_model.onnx zu decoder_model_merged.onnx zusammen,
    wie von @huggingface/transformers v4 (Node.js CPU & Browser WebGPU/WASM) erwartet
  - Verifiziert das fertige Paket direkt per CPU-Smoke-Test

Verwendung (z. B. nach dem Colab-Training ohne Neutraining):
  python3 ml/package_byt5_onnx.py \
    --source-dir ml/artifacts/bebbisch-byt5-small/onnx \
    --output-dir ml/artifacts/bebbisch-mt-v1-onnx
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import shutil
import tempfile
import time
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SOURCE = ROOT / "ml/artifacts/bebbisch-byt5-small/onnx"
DEFAULT_CHECKPOINT = ROOT / "ml/artifacts/bebbisch-byt5-small/checkpoint-1686"
DEFAULT_OUTPUT = ROOT / "ml/artifacts/bebbisch-mt-v1-onnx"
DEFAULT_EVAL = ROOT / "ml/artifacts/eval-byt5.json"

METADATA_FILES = (
    "config.json",
    "generation_config.json",
    "tokenizer_config.json",
    "special_tokens_map.json",
    "added_tokens.json",
)


def dir_size_mb(path: Path) -> float:
    return round(sum(p.stat().st_size for p in path.rglob("*") if p.is_file()) / (1024 * 1024), 1)


def merge_byt5_decoders(decoder_path: Path, decoder_with_past_path: Path, out_path: Path) -> None:
    try:
        from optimum.onnx.graph_transformations import merge_decoders
    except ImportError:
        from optimum.onnx import merge_decoders  # type: ignore[no-redef]

    import onnx

    print(f"[Package] Führe {decoder_path.name} + {decoder_with_past_path.name} -> {out_path.name} zusammen ...")
    merged = merge_decoders(
        decoder=str(decoder_path),
        decoder_with_past=str(decoder_with_past_path),
        save_path=str(out_path),
        strict=False,
    )
    if not out_path.exists() and merged is not None:
        onnx.save_model(merged, str(out_path))
    if not out_path.exists():
        raise RuntimeError(f"Konnte {out_path} nicht erzeugen.")


def quantize_int8(src: Path, dst: Path) -> None:
    from onnxruntime.quantization import QuantType, quantize_dynamic

    print(f"[Package] Quantisiere {src.name} -> onnx/{dst.name} (INT8 QUInt8) ...")
    quantize_dynamic(
        model_input=str(src),
        model_output=str(dst),
        weight_type=QuantType.QUInt8,
    )


def write_model_card(output_dir: Path, repo_id: str, eval_path: Path | None, size_mb: float) -> None:
    eval_block = ""
    if eval_path and eval_path.exists():
        rep: dict[str, Any] = json.loads(eval_path.read_text(encoding="utf-8"))
        ov = rep.get("overall", {})
        by_b = rep.get("byBucket", {})
        mod = by_b.get("de→bs:modern", {})
        trad = by_b.get("de→bs:traditional", {})
        bsde = by_b.get("bs→de", {})
        eval_block = f"""
## Held-Out Benchmark (160 ungesehene Sätze auf CPU)

| Richtung / Modus | Fälle | Exakt % | chrF Ø | Verbotene Formen |
|---|---:|---:|---:|---:|
| `de→bs:modern` | {mod.get('cases', 60)} | {mod.get('exactMatchRate', 0):.1f}% | {mod.get('avgChrF', 0):.2f} | {mod.get('totalForbiddenHits', 0)} |
| `de→bs:traditional` | {trad.get('cases', 60)} | {trad.get('exactMatchRate', 0):.1f}% | {trad.get('avgChrF', 0):.2f} | {trad.get('totalForbiddenHits', 0)} |
| `bs→de` | {bsde.get('cases', 40)} | {bsde.get('exactMatchRate', 0):.1f}% | {bsde.get('avgChrF', 0):.2f} | {bsde.get('totalForbiddenHits', 0)} |
| **Gesamt** | **{ov.get('cases', 160)}** | **{ov.get('exactMatchRate', 0):.1f}%** | **{ov.get('avgChrF', 0):.2f}** | **{ov.get('totalForbiddenHits', 0)}** |
"""

    card = f"""---
license: apache-2.0
language:
- de
- gsw
tags:
- baseldeutsch
- baseldytsch
- swiss-german
- alemannic
- translation
- byt5
- onnx
- transformers.js
base_model: google/byt5-small
---

# {repo_id}

Eigenes, komplett lokal ausführbares Übersetzungsmodell von **[Bebbisch.ch](https://bebbisch.ch)** für **Modernes Baseldütsch**, **Traditionelles Baseldytsch** und **Hochdeutsch** (`DE ↔ BS`).

- **Basismodell:** `google/byt5-small` (Byte-Level Encoder-Decoder, Apache 2.0)
- **Trainingsdaten:** Bebbisch.ch Community-Korpus & offene Quellen (CC BY-SA 4.0)
- **Format:** INT8-quantisiertes ONNX (`onnx/encoder_model_quantized.onnx` + `onnx/decoder_model_merged_quantized.onnx`, **{size_mb:.1f} MB** gesamt)
- **Laufzeiten:** Node.js CPU (`@huggingface/transformers` / `onnxruntime-node`) & Browser WebGPU/WASM
{eval_block}
## Aufgaben-Präfixe

- `<de2bs_mod> <Hochdeutsch>` → Modernes Baseldütsch
- `<de2bs_trad> <Hochdeutsch>` → Traditionelles Baseldytsch
- `<bs2de> <Baseldeutsch>` → Schweizer Standarddeutsch (ohne `ß`, immer `ss`)

## Aktivierung auf Cloudron / Bebbisch.ch

```env
LOCAL_ONNX_MODEL={repo_id}
LOCAL_ONNX_ARCH=byt5
LOCAL_ONNX_DTYPE=q8
BROWSER_ONNX_MODEL={repo_id}
BROWSER_ONNX_ARCH=byt5
```
"""
    (output_dir / "README.md").write_text(card, encoding="utf-8")


def smoke_test_packaged_model(output_dir: Path) -> None:
    from optimum.onnxruntime import ORTModelForSeq2SeqLM
    from transformers import AutoTokenizer

    print(f"\n[Smoke-Test] Lade verpacktes INT8-Modell auf CPU aus {output_dir} ...")
    tok = AutoTokenizer.from_pretrained(str(output_dir))
    model = ORTModelForSeq2SeqLM.from_pretrained(
        str(output_dir),
        subfolder="onnx",
        encoder_file_name="encoder_model_quantized.onnx",
        decoder_file_name="decoder_model_merged_quantized.onnx",
        use_cache=True,
        use_merged=True,
        provider="CPUExecutionProvider",
    )

    samples = [
        ("<de2bs_mod>", "Wir gehen am Samstag mit dem Tram nach Riehen."),
        ("<de2bs_trad>", "Wir gehen am Samstag mit dem Tram nach Riehen."),
        ("<de2bs_mod>", "Meine Grossmutter hat mir ein Stück Kuchen gegeben."),
        ("<bs2de>", "Ych ha myy Billett im Dram vor em Zmiddaag verloore."),
    ]
    for prefix, text in samples:
        t0 = time.perf_counter()
        inp = tok(f"{prefix} {text}", return_tensors="pt", truncation=True, max_length=320)
        out_ids = model.generate(**inp, max_new_tokens=200, num_beams=2)
        out_text = tok.decode(out_ids[0], skip_special_tokens=True).strip()
        ms = (time.perf_counter() - t0) * 1000.0
        print(f"  {prefix:<12} ({ms:5.0f} ms): {text}  =>  {out_text}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Package ByT5 ONNX INT8 model for Transformers.js v4 & Hugging Face Hub")
    parser.add_argument("--source-dir", type=Path, default=DEFAULT_SOURCE, help="Existing ByT5 ONNX export directory")
    parser.add_argument("--checkpoint-dir", type=Path, default=DEFAULT_CHECKPOINT, help="Fallback PyTorch checkpoint if --source-dir lacks FP32 ONNX")
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT, help="Clean output directory ready for HF upload / Cloudron")
    parser.add_argument("--repo-id", default="bebbisch/bebbisch-mt-v1-onnx", help="Target HF repo ID for README model card")
    parser.add_argument("--eval-json", type=Path, default=DEFAULT_EVAL, help="Optional eval JSON to embed in README")
    parser.add_argument("--skip-smoke-test", action="store_true")
    args = parser.parse_args()

    src_dir: Path = args.source_dir
    out_dir: Path = args.output_dir
    onnx_out = out_dir / "onnx"

    if out_dir.exists():
        shutil.rmtree(out_dir)
    onnx_out.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(prefix="bebbisch-byt5-pkg-") as tmp:
        tmp_dir = Path(tmp)
        work_dir = src_dir

        has_split_decoders = (src_dir / "decoder_model.onnx").exists() and (src_dir / "decoder_with_past_model.onnx").exists()
        has_merged_decoder = (src_dir / "decoder_model_merged.onnx").exists()

        if not has_split_decoders and not has_merged_decoder:
            if not args.checkpoint_dir.exists():
                raise SystemExit(
                    f"Weder ONNX-Quellordner ({src_dir}) noch PyTorch-Checkpoint ({args.checkpoint_dir}) gefunden."
                )
            from optimum.onnxruntime import ORTModelForSeq2SeqLM
            from transformers import AutoTokenizer

            print(f"[Package] Exportiere Checkpoint {args.checkpoint_dir} nach ONNX ...")
            tok = AutoTokenizer.from_pretrained(str(args.checkpoint_dir))
            ort_model = ORTModelForSeq2SeqLM.from_pretrained(str(args.checkpoint_dir), export=True)
            ort_model.save_pretrained(str(tmp_dir))
            tok.save_pretrained(str(tmp_dir))
            work_dir = tmp_dir
            has_split_decoders = (work_dir / "decoder_model.onnx").exists() and (work_dir / "decoder_with_past_model.onnx").exists()
            has_merged_decoder = (work_dir / "decoder_model_merged.onnx").exists()

        # 1. Root metadata files
        for fname in METADATA_FILES:
            candidate = work_dir / fname
            if not candidate.exists() and args.checkpoint_dir.exists():
                candidate = args.checkpoint_dir / fname
            if candidate.exists():
                shutil.copy2(candidate, out_dir / fname)

        # 2. Encoder INT8
        enc_q8_dst = onnx_out / "encoder_model_quantized.onnx"
        if (work_dir / "encoder_model_quantized.onnx").exists():
            print("[Package] Übernehme bestehende encoder_model_quantized.onnx ...")
            shutil.copy2(work_dir / "encoder_model_quantized.onnx", enc_q8_dst)
        elif (work_dir / "encoder_model.onnx").exists():
            quantize_int8(work_dir / "encoder_model.onnx", enc_q8_dst)
        else:
            raise SystemExit(f"Kein encoder_model.onnx in {work_dir} gefunden.")

        # 3. Merged Decoder INT8 (required by @huggingface/transformers v4)
        dec_merged_q8_dst = onnx_out / "decoder_model_merged_quantized.onnx"
        if (work_dir / "decoder_model_merged_quantized.onnx").exists():
            print("[Package] Übernehme bestehende decoder_model_merged_quantized.onnx ...")
            shutil.copy2(work_dir / "decoder_model_merged_quantized.onnx", dec_merged_q8_dst)
        else:
            if has_merged_decoder:
                merged_fp32 = work_dir / "decoder_model_merged.onnx"
            elif has_split_decoders:
                merged_fp32 = tmp_dir / "decoder_model_merged.onnx"
                merge_byt5_decoders(
                    work_dir / "decoder_model.onnx",
                    work_dir / "decoder_with_past_model.onnx",
                    merged_fp32,
                )
            else:
                raise SystemExit(f"Keine Decoder-ONNX-Dateien in {work_dir} gefunden.")

            quantize_int8(merged_fp32, dec_merged_q8_dst)

    total_mb = dir_size_mb(out_dir)
    write_model_card(out_dir, args.repo_id, args.eval_json, total_mb)

    print(f"\n[Package] ✅ Sauberes Transformers.js v4 Paket erstellt unter: {out_dir}")
    print(f"[Package] Gesamtgrösse: {total_mb:.1f} MB")
    for p in sorted(out_dir.rglob("*")):
        if p.is_file():
            mb = p.stat().st_size / (1024 * 1024)
            print(f"  - {p.relative_to(out_dir)} ({mb:.1f} MB)")

    if not args.skip_smoke_test:
        smoke_test_packaged_model(out_dir)


if __name__ == "__main__":
    main()
