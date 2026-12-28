import json
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ml.rewards import (
    best_chrf,
    check_bs_to_de_output,
    check_dialect_output,
    compute_chrf,
    compute_translation_reward,
    grpo_reward_func,
    is_exact_match,
)


class TestMlRewardsParity(unittest.TestCase):
    def test_dialect_check_catches_non_basel_and_traditional_leaks(self) -> None:
        bad = check_dialect_output("Das gaht nöd, mir händ kei Zyt.", "modern")
        self.assertFalse(bad.ok)
        rule_ids = {v.rule_id for v in bad.violations}
        self.assertIn("forbid-gaht", rule_ids)
        self.assertIn("forbid-noed", rule_ids)
        self.assertIn("forbid-haend", rule_ids)

        trad_bad = check_dialect_output(
            "S Chind chauft Chueche und ich weiss nid.",
            "traditional",
            "Das Kind kauft Kuchen und ich weiss nicht.",
        )
        self.assertFalse(trad_bad.ok)
        trad_ids = {v.rule_id for v in trad_bad.violations}
        self.assertIn("trad-k-chind", trad_ids)
        self.assertIn("trad-k-chaufe", trad_ids)
        self.assertIn("trad-k-chueche", trad_ids)
        self.assertNotIn("trad-nid", trad_ids)

        # Context traps parity
        trap = check_dialect_output(
            "Myr hän geschter es Stugg Chueche gäge und myr go noch Rieh.",
            "traditional",
            "Wir sind gestern gegangen, haben ein Stück Kuchen gegeben und wir gehen nach Riehen.",
        )
        trap_ids = {v.rule_id for v in trap.violations}
        self.assertIn("ctx-gegeben-gaege", trap_ids)
        self.assertIn("trad-stueck-stigg", trap_ids)
        self.assertIn("ctx-wir-gehen", trap_ids)
        self.assertIn("ctx-riehen", trap_ids)

        # German noun "Säge" must not trigger false positive
        saege = check_dialect_output("Gib mr bitte d Säge.", "modern", "Gib mir bitte die Säge.")
        self.assertTrue(saege.ok)

    def test_bs_to_de_check_catches_helvetisms(self) -> None:
        bad = check_bs_to_de_output("Ich fahre gerne Velo im Dram mit Billett.")
        self.assertFalse(bad.ok)
        found = {v.found.lower() for v in bad.violations}
        self.assertEqual(found, {"velo", "dram", "billett"})

        good = check_bs_to_de_output("Ich fahre gerne Fahrrad in der Strassenbahn mit Fahrkarte.")
        self.assertTrue(good.ok)

    def test_chrf_and_exact_match_parity(self) -> None:
        self.assertEqual(compute_chrf("Myr sinn gange.", "Myr sinn gange."), 100.0)
        self.assertEqual(compute_chrf("abc", "xyz"), 0.0)
        self.assertTrue(
            is_exact_match(
                "Är het gsait, dass är nit koo ka!",
                ["Är het gsait, ass är nit koo kaa.", "Är het gsait, dass är nit koo ka."],
            )
        )
        self.assertEqual(
            best_chrf(
                "Är het gsait, dass är nit koo ka.",
                ["Är het gsait, ass är nit koo kaa.", "Är het gsait, dass är nit koo ka."],
            ),
            100.0,
        )

    def test_grpo_reward_prefers_authentic_basel_over_zurich_or_chatter(self) -> None:
        src = "Wir haben keine Zeit und müssen jetzt gehen."
        refs = ["Myr hän kai Zytt und mien jetzt goo."]

        perfect = compute_translation_reward(refs[0], src, "de-to-bs", "traditional", refs)
        zurich = compute_translation_reward(
            "Mir händ kei Zyt und müend jetzt gah.", src, "de-to-bs", "traditional", refs
        )
        chatter = compute_translation_reward(
            "Übersetzung:\nMyr hän kai Zytt und mien jetzt goo.", src, "de-to-bs", "traditional", refs
        )

        self.assertEqual(perfect, 1.0)
        self.assertLess(zurich, 0.0)
        self.assertGreater(perfect, chatter)

        batch_rewards = grpo_reward_func(
            completions=[[{"role": "assistant", "content": refs[0]}], "Mir händ kei Zyt."],
            sourceText=[src, src],
            direction=["de-to-bs", "de-to-bs"],
            style=["traditional", "traditional"],
            references=[refs, refs],
        )
        self.assertEqual(len(batch_rewards), 2)
        self.assertGreater(batch_rewards[0], batch_rewards[1])

    def test_fractional_sampling_and_swiss_standard(self) -> None:
        from ml.train_byt5 import apply_sample_weighting
        rows = [{"weight": 0.59, "id": i} for i in range(1000)]
        a = apply_sample_weighting(rows, seed=35)
        self.assertEqual(a, apply_sample_weighting(rows, seed=35))
        self.assertTrue(500 < len(a) < 675)
        self.assertEqual(apply_sample_weighting([{"weight": 0}]), [])
        self.assertTrue(check_bs_to_de_output("Das Velo steht auf dem Trottoir.", swiss=True).ok)

    def test_golden_eval_files_pass_python_verifier(self) -> None:
        de_bs_path = ROOT / "data/eval/de-bs-golden.jsonl"
        for line in de_bs_path.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            item = json.loads(line)
            self.assertTrue(
                check_dialect_output(item["bs_modern"], "modern", item["de"]).ok,
                f"Python verifier flagged modern golden {item['id']}: {item['bs_modern']}",
            )
            self.assertTrue(
                check_dialect_output(item["bs_traditional"], "traditional", item["de"]).ok,
                f"Python verifier flagged traditional golden {item['id']}: {item['bs_traditional']}",
            )

        bs_de_path = ROOT / "data/eval/bs-de-golden.jsonl"
        for line in bs_de_path.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            item = json.loads(line)
            self.assertTrue(
                check_bs_to_de_output(item["de"]).ok,
                f"Python verifier flagged BS->DE golden {item['id']}: {item['de']}",
            )


if __name__ == "__main__":
    unittest.main()
