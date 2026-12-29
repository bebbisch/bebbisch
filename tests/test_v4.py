import unittest

from ml.train_byt5 import EpochSampler, check_lengths, task_metrics


class V4Test(unittest.TestCase):
    def test_coverage_rotation(self):
        rows = [{"task": "bs2de", "weight": 0.5}] * 20 + [{"task": "de2bs_modern", "weight": 1.5}] * 4
        sampler = EpochSampler(rows, 8)
        first = list(sampler)
        self.assertEqual(first, list(EpochSampler(rows, 8)))
        self.assertEqual(len(sampler), 16)
        sampler.set_epoch(1)
        second = list(sampler)
        self.assertEqual(set(first + second), set(range(24)))
        self.assertEqual(len(first), len(second))
        sampler.set_epoch(0)
        self.assertEqual(list(sampler), first)
        self.assertEqual(list(EpochSampler([{"weight": 0}])), [])

    def test_product_macro(self):
        tasks = ["bs2de", "bs2de", "de2bs_modern", "de2bs_trad", "modern2trad"]
        metrics = task_metrics([{"task": t} for t in tasks], [20, 40, 60, 90, 100])
        self.assertEqual(metrics["chrf_product"], 60)
        self.assertEqual(metrics["chrf_bs2de"], 30)
        self.assertEqual(metrics["chrf_modern2trad"], 100)

    def test_bytes_and_eos(self):
        rows = [{"id": "sample", "input": "<bs2de> ü", "target": "Ä"}]
        check_lengths(rows, 11, 3)
        for x, y in [(10, 3), (11, 2)]:
            with self.assertRaisesRegex(ValueError, "sample"):
                check_lengths(rows, x, y)
