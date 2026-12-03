#!/usr/bin/env python3
"""
Bebbisch.ch – Kandidat 2: Edge-SLM Fine-Tuning mit LoRA SFT + GRPO/RLVR (Qwen/Qwen3-0.6B, Apache 2.0).

2-Stufen-Pipeline (State of the Art 2025/2026):
  Stufe 1 (SFT):  Kompaktes LoRA Supervised Fine-Tuning auf data/training/generated/chat-sft-train.jsonl
                  (mit deaktiviertem <think>-Modus für latenzfreie Direktübersetzung).
  Stufe 2 (GRPO): Reinforcement Learning with Verifiable Rewards (RLVR) via TRL GRPOTrainer auf
                  data/training/generated/grpo-prompts-train.jsonl mit ml/rewards.py
                  (chrF + dialectCheck.ts + Format-Treue direkt als Reward-Funktion!).
  Export:         Merged LoRA -> eigenständiges Apache-2.0-Modell -> ONNX (für Transformers.js v4 & CPU).

Verwendung:
  python3 ml/train_qwen3_grpo.py --dry-run
  python3 ml/train_qwen3_grpo.py --stage all --sft-epochs 4 --grpo-steps 300 --export-onnx
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import subprocess
import sys
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ml.rewards import grpo_reward_func  # noqa: E402

DEFAULT_SFT_TRAIN = ROOT / "data/training/generated/chat-sft-train.jsonl"
DEFAULT_SFT_VAL = ROOT / "data/training/generated/chat-sft-val.jsonl"
DEFAULT_GRPO_TRAIN = ROOT / "data/training/generated/grpo-prompts-train.jsonl"
DEFAULT_OUT = ROOT / "ml/artifacts/bebbisch-qwen3-0.6b"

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


def export_causal_lm_to_onnx(model_dir: Path, onnx_dir: Path) -> None:
    """Exports merged CausalLM checkpoint to ONNX with KV-cache for Transformers.js v4 & onnxruntime-node."""
    from optimum.onnxruntime import ORTModelForCausalLM
    from transformers import AutoTokenizer

    onnx_dir.mkdir(parents=True, exist_ok=True)
    print(f"[ONNX] Exportiere Qwen3-Checkpoint aus {model_dir} nach {onnx_dir} ...")
    tokenizer = AutoTokenizer.from_pretrained(str(model_dir))
    ort_model = ORTModelForCausalLM.from_pretrained(str(model_dir), export=True)
    ort_model.save_pretrained(str(onnx_dir))
    tokenizer.save_pretrained(str(onnx_dir))
    print(
        f"[ONNX] Export abgeschlossen in {onnx_dir}.\n"
        "       Tipp für 4-Bit WebGPU/CPU Quantisierung (q4): "
        "ONNX Runtime MatMulNBits oder Transformers.js Quantisierung anwenden."
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Train Qwen3-0.6B with LoRA SFT + GRPO (RLVR) for Bebbisch.ch")
    parser.add_argument("--base-model", default="Qwen/Qwen3-0.6B", help="Base Apache-2.0 causal LM")
    parser.add_argument("--stage", choices=["sft", "grpo", "all"], default="all")
    parser.add_argument("--sft-train", type=Path, default=DEFAULT_SFT_TRAIN)
    parser.add_argument("--sft-val", type=Path, default=DEFAULT_SFT_VAL)
    parser.add_argument("--grpo-train", type=Path, default=DEFAULT_GRPO_TRAIN)
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUT)
    parser.add_argument("--sft-epochs", type=float, default=4.0)
    parser.add_argument("--sft-lr", type=float, default=2e-4)
    parser.add_argument("--grpo-steps", type=int, default=300)
    parser.add_argument("--grpo-lr", type=float, default=1e-5)
    parser.add_argument("--grpo-generations", type=int, default=4, help="Num rollouts per prompt in GRPO")
    parser.add_argument("--lora-r", type=int, default=16)
    parser.add_argument("--lora-alpha", type=int, default=32)
    parser.add_argument("--batch-size", type=int, default=8)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--export-onnx", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    for p in (args.sft_train, args.sft_val, args.grpo_train):
        if not p.exists():
            raise SystemExit(
                f"Trainingsdatei fehlt: {p}. Bitte zuerst `npm run data:build-corpus` ausführen."
            )

    sft_train_rows = load_jsonl(args.sft_train)
    sft_val_rows = load_jsonl(args.sft_val)
    grpo_rows = load_jsonl(args.grpo_train)

    print(f"[Qwen3-GRPO] Basis-Modell:  {args.base_model}")
    print(f"[Qwen3-GRPO] SFT-Daten:     {len(sft_train_rows)} train / {len(sft_val_rows)} val")
    print(f"[Qwen3-GRPO] GRPO-Prompts:  {len(grpo_rows)}")

    if args.dry_run:
        # Sanity-check reward function on the first GRPO sample (good reference vs deliberately bad Zurich leak)
        sample = grpo_rows[0]
        good_r = grpo_reward_func(
            [sample["references"][0]],
            [sample["sourceText"]],
            [sample["direction"]],
            [sample["style"]],
            [sample["references"]],
        )[0]
        bad_r = grpo_reward_func(
            ["Das gaht nöd, mir händ kei Zyt."],
            [sample["sourceText"]],
            ["de-to-bs"],
            ["traditional"],
            [sample["references"]],
        )[0]
        print(f"[Qwen3-GRPO] Reward-Check: Referenz={good_r:+.3f} vs. Zürcher Fehler={bad_r:+.3f}")
        print("[Qwen3-GRPO] Dry-Run erfolgreich abgeschlossen.")
        return

    import torch
    from datasets import Dataset
    from peft import LoraConfig, PeftModel
    from transformers import AutoModelForCausalLM, AutoTokenizer
    from trl import GRPOConfig, GRPOTrainer, SFTConfig, SFTTrainer

    use_bf16 = torch.cuda.is_available() and torch.cuda.is_bf16_supported()
    torch_dtype = torch.bfloat16 if use_bf16 else torch.float16

    tokenizer = AutoTokenizer.from_pretrained(args.base_model)
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token

    def format_chat(messages: list[dict[str, str]], add_generation_prompt: bool = False) -> str:
        try:
            return tokenizer.apply_chat_template(
                messages,
                tokenize=False,
                add_generation_prompt=add_generation_prompt,
                enable_thinking=False,
            )
        except TypeError:
            return tokenizer.apply_chat_template(
                messages,
                tokenize=False,
                add_generation_prompt=add_generation_prompt,
            )

    sft_merged_dir = args.output_dir / "sft-merged"
    final_merged_dir = args.output_dir / "final-merged"

    lora_config = LoraConfig(
        r=args.lora_r,
        lora_alpha=args.lora_alpha,
        lora_dropout=0.05,
        bias="none",
        task_type="CAUSAL_LM",
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
    )

    # --- Stage 1: LoRA SFT ---
    if args.stage in ("sft", "all"):
        print("\n[Stufe 1/2] Starte LoRA Supervised Fine-Tuning (SFT)...")
        sft_train_ds = Dataset.from_list(
            [{"text": format_chat(r["messages"], add_generation_prompt=False)} for r in sft_train_rows]
        )
        sft_val_ds = Dataset.from_list(
            [{"text": format_chat(r["messages"], add_generation_prompt=False)} for r in sft_val_rows]
        )

        base_model = AutoModelForCausalLM.from_pretrained(args.base_model, torch_dtype=torch_dtype)
        sft_adapter_dir = args.output_dir / "sft-lora"
        sft_args = SFTConfig(
            output_dir=str(sft_adapter_dir),
            dataset_text_field="text",
            max_length=256,
            num_train_epochs=args.sft_epochs,
            learning_rate=args.sft_lr,
            per_device_train_batch_size=args.batch_size,
            per_device_eval_batch_size=args.batch_size,
            gradient_accumulation_steps=2,
            eval_strategy="epoch",
            save_strategy="epoch",
            save_total_limit=2,
            bf16=use_bf16,
            fp16=not use_bf16 and torch.cuda.is_available(),
            logging_steps=50,
            seed=args.seed,
            report_to="none",
        )
        sft_trainer = SFTTrainer(
            model=base_model,
            args=sft_args,
            train_dataset=sft_train_ds,
            eval_dataset=sft_val_ds,
            processing_class=tokenizer,
            peft_config=lora_config,
        )
        sft_trainer.train()
        sft_trainer.save_model(str(sft_adapter_dir / "best"))

        # Merge SFT LoRA into a clean base checkpoint for Stage 2 GRPO
        merged = sft_trainer.model.merge_and_unload()
        merged.save_pretrained(str(sft_merged_dir))
        tokenizer.save_pretrained(str(sft_merged_dir))
        print(f"[Stufe 1/2] SFT-Checkpoint gemerged unter: {sft_merged_dir}")

    # --- Stage 2: GRPO (RLVR with dialectCheck + chrF) ---
    if args.stage in ("grpo", "all"):
        print("\n[Stufe 2/2] Starte GRPO / RLVR Training mit Bebbisch-Rewards (dialectCheck + chrF)...")
        grpo_init_model = str(sft_merged_dir) if sft_merged_dir.exists() else args.base_model
        grpo_records = [
            {
                "prompt": format_chat(
                    [
                        {"role": "system", "content": COMPACT_SYSTEM_PROMPT},
                        {"role": "user", "content": r["prompt"]},
                    ],
                    add_generation_prompt=True,
                ),
                "sourceText": r["sourceText"],
                "direction": r["direction"],
                "style": r["style"],
                "references": r["references"],
            }
            for r in grpo_rows
        ]
        grpo_ds = Dataset.from_list(grpo_records)
        grpo_adapter_dir = args.output_dir / "grpo-lora"

        grpo_lora = LoraConfig(
            r=max(4, args.lora_r // 2),
            lora_alpha=args.lora_alpha,
            lora_dropout=0.0,
            bias="none",
            task_type="CAUSAL_LM",
            target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
        )

        import inspect

        # Ensure per_device_train_batch_size is a positive multiple of num_generations (required by TRL GRPO)
        grpo_bs = max(args.grpo_generations, (max(2, args.batch_size // 2) // args.grpo_generations) * args.grpo_generations)
        grpo_kwargs: dict[str, Any] = {
            "output_dir": str(grpo_adapter_dir),
            "max_steps": args.grpo_steps,
            "learning_rate": args.grpo_lr,
            "per_device_train_batch_size": grpo_bs,
            "gradient_accumulation_steps": 2,
            "num_generations": args.grpo_generations,
            "max_prompt_length": 160,
            "max_completion_length": 128,
            "bf16": use_bf16,
            "fp16": not use_bf16 and torch.cuda.is_available(),
            "logging_steps": 20,
            "save_steps": 100,
            "seed": args.seed,
            "report_to": "none",
        }
        valid_grpo_params = set(inspect.signature(GRPOConfig.__init__).parameters)
        filtered_grpo_kwargs = {k: v for k, v in grpo_kwargs.items() if k in valid_grpo_params}
        grpo_config = GRPOConfig(**filtered_grpo_kwargs)

        grpo_trainer = GRPOTrainer(
            model=grpo_init_model,
            processing_class=tokenizer,
            reward_funcs=grpo_reward_func,
            args=grpo_config,
            train_dataset=grpo_ds,
            peft_config=grpo_lora,
        )
        grpo_trainer.train()
        grpo_trainer.save_model(str(grpo_adapter_dir / "best"))

        base_for_merge = AutoModelForCausalLM.from_pretrained(grpo_init_model, torch_dtype=torch_dtype)
        merged_final = PeftModel.from_pretrained(base_for_merge, str(grpo_adapter_dir / "best")).merge_and_unload()
        merged_final.save_pretrained(str(final_merged_dir))
        tokenizer.save_pretrained(str(final_merged_dir))
        print(f"[Stufe 2/2] Finales GRPO-Modell gespeichert unter: {final_merged_dir}")
    elif sft_merged_dir.exists():
        final_merged_dir = sft_merged_dir

    if args.export_onnx:
        export_causal_lm_to_onnx(final_merged_dir, args.output_dir / "onnx")


if __name__ == "__main__":
    main()
