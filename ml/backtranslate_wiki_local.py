#!/usr/bin/env python3
"""
Bebbisch.ch – Lokale GPU-Back-Translation für echte Baseldeutsche Wikipedia-Sätze (CC BY-SA 4.0).

Nutzt ein offenes Apache-2.0-Modell (Standard: Qwen/Qwen2.5-3B-Instruct) direkt auf der
Colab-GPU (keine externen API-Keys, 0 CHF Kosten), um authentische Baseldytsch-Sätze aus
`data/imported/wikipedia-baseldytsch-samples.jsonl` ins saubere Schweizer Standarddeutsch
(ohne ß, ohne Helvetismen) zu übersetzen.

Qualitäts-Gates:
  - Prüft jede generierte DE-Übersetzung mit `ml/rewards.py` (`check_bs_to_de_output`)
  - Prüft Längenverhältnis (0.55..1.85) & entfernt Meta-Kommentare / Zeilenumbrüche
  - Schreibt `data/training/synthetic/wiki-basel-backtranslated.jsonl` (CC BY-SA 4.0);
    `npm run data:build-corpus` ergänzt danach automatisch `bs_modern` via `convertBaselStyle`
    und prüft strikt gegen den Held-Out-Guard (0 % Leakage).

Verwendung (auf Colab L4 / T4 GPU, ~1–2 Minuten für 635 Sätze):
  python3 ml/backtranslate_wiki_local.py --limit 650 --batch-size 16
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import re
import sys
import time
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ml.rewards import check_bs_to_de_output  # noqa: E402

DEFAULT_IN = ROOT / "data/imported/wikipedia-baseldytsch-samples.jsonl"
DEFAULT_OUT = ROOT / "data/training/synthetic/wiki-basel-backtranslated.jsonl"

SYSTEM_PROMPT = (
    "Du bist ein präziser Übersetzer von Baseldeutsch (Baseldytsch) in reines Schweizer Standarddeutsch. "
    "Verwende immer 'ss' statt 'ß', keine Helvetismen (also Fahrrad statt Velo, Fahrkarte statt Billett, "
    "einkaufen statt poschte, schauen statt luege, arbeiten statt schaffe, Frühstück statt Zmorge). "
    "Gib ausschliesslich den übersetzten deutschen Satz zurück – keine Erklärungen, keine Anführungszeichen."
)


def clean_de_output(raw: str) -> str:
    text = re.sub(r"<think>[\s\S]*?</think>", "", raw, flags=re.IGNORECASE).strip()
    text = text.replace("ß", "ss")
    if "\n" in text:
        for line in text.splitlines():
            line = line.strip()
            if line:
                text = line
                break
    text = re.sub(r"^(?:übersetzung|hochdeutsch|deutsch)\s*:\s*", "", text, flags=re.IGNORECASE).strip()
    if len(text) >= 2 and ((text[0] == '"' and text[-1] == '"') or (text[0] == "«" and text[-1] == "»")):
        text = text[1:-1].strip()
    return text


def main() -> None:
    parser = argparse.ArgumentParser(description="Local GPU back-translation of Baseldytsch Wikipedia sentences (CC BY-SA 4.0)")
    parser.add_argument("--input", type=Path, default=DEFAULT_IN)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUT)
    parser.add_argument("--model", default="Qwen/Qwen2.5-3B-Instruct", help="Apache 2.0 teacher model")
    parser.add_argument("--limit", type=int, default=650)
    parser.add_argument("--batch-size", type=int, default=16)
    args = parser.parse_args()

    if not args.input.exists():
        raise SystemExit(f"Eingabedatei nicht gefunden: {args.input}")

    raw_rows: list[dict[str, Any]] = []
    seen: set[str] = set()
    with args.input.open("r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            row = json.loads(line)
            bs = str(row.get("bs_text") or row.get("bs_traditional") or "").strip()
            if len(bs) < 20 or len(bs) > 220:
                continue
            if any(tok in bs for tok in ("[[", "]]", "{{", "}}", "http://", "https://", "|")):
                continue
            key = bs.lower()
            if key in seen:
                continue
            seen.add(key)
            raw_rows.append({"id": row.get("id", f"wiki-{len(raw_rows)+1}"), "bs": bs, "source": row.get("source_name", "Alemannische Wikipedia (Baseldytsch)")})
            if len(raw_rows) >= args.limit:
                break

    print(f"[Wiki-BT] {len(raw_rows)} authentische Baseldytsch-Sätze geladen aus {args.input}")
    if not raw_rows:
        return

    import torch
    from transformers import AutoModelForCausalLM, AutoTokenizer

    dtype = torch.bfloat16 if torch.cuda.is_available() and torch.cuda.is_bf16_supported() else torch.float16
    print(f"[Wiki-BT] Lade {args.model} ({dtype}) ...")
    tokenizer = AutoTokenizer.from_pretrained(args.model, padding_side="left")
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token
    model = AutoModelForCausalLM.from_pretrained(args.model, dtype=dtype, device_map="auto")
    model.eval()

    accepted: list[dict[str, Any]] = []
    rejected = 0
    t0 = time.perf_counter()

    for start in range(0, len(raw_rows), args.batch_size):
        batch = raw_rows[start : start + args.batch_size]
        prompts = []
        for item in batch:
            msgs = [
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": item["bs"]},
            ]
            try:
                p = tokenizer.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True, enable_thinking=False)
            except TypeError:
                p = tokenizer.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True)
            prompts.append(p)

        enc = tokenizer(prompts, return_tensors="pt", padding=True, truncation=True, max_length=384).to(model.device)
        prompt_len = enc["input_ids"].shape[1]
        with torch.no_grad():
            out_ids = model.generate(
                **enc,
                max_new_tokens=160,
                do_sample=False,
                pad_token_id=tokenizer.pad_token_id,
            )

        for idx, item in enumerate(batch):
            gen_text = tokenizer.decode(out_ids[idx][prompt_len:], skip_special_tokens=True)
            de = clean_de_output(gen_text)
            bs = item["bs"]
            ratio = len(de) / max(1, len(bs))
            chk = check_bs_to_de_output(de)
            if not de or len(de) < 15 or ratio < 0.55 or ratio > 1.85 or not chk.ok:
                rejected += 1
                continue
            accepted.append(
                {
                    "id": f"wiki-bt-{len(accepted) + 1:04d}",
                    "entry_type": "phrase",
                    "de": de,
                    "bs_traditional": bs,
                    "source_name": f"{item['source']} (Local GPU Back-Translation)",
                    "source_license": "CC BY-SA 4.0",
                    "status": "synthetic",
                }
            )

        done = min(len(raw_rows), start + args.batch_size)
        if done % (args.batch_size * 5) == 0 or done == len(raw_rows):
            elapsed = time.perf_counter() - t0
            print(f"  [Wiki-BT] {done}/{len(raw_rows)} verarbeitet ({len(accepted)} akzeptiert, {rejected} verworfen, {elapsed:.1f}s)")

    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", encoding="utf-8") as f:
        for row in accepted:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")

    print(f"[Wiki-BT] ✅ {len(accepted)} saubere Wikipedia-Back-Translations gespeichert unter: {args.output}")


if __name__ == "__main__":
    main()
