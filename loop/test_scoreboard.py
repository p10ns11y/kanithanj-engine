import unittest
from scoreboard import load, summary, minutes, markdown, svg


class ScoreboardTest(unittest.TestCase):
    def test_rows_parse_and_have_fields(self):
        for r in load():
            for k in ("chunk", "linear", "planned", "delivered", "sha", "rework_loops"):
                self.assertIn(k, r)

    def test_minutes_null_when_unknown(self):
        self.assertIsNone(minutes({"start": None, "end": "2026-10-20T00:00:00+02:00"}))
        self.assertEqual(minutes({"start": "2026-10-20T00:00:00+02:00", "end": "2026-10-20T00:30:00+02:00"}), 30.0)

    def test_summary_counts(self):
        rows = [
            {"planned": True, "delivered": True, "checks": {"ci_first_try": True}, "mutation": {"score": 0.9}, "start": None, "end": None, "rework_loops": None},
            {"planned": True, "delivered": False, "checks": None, "mutation": None, "start": None, "end": None, "rework_loops": None},
            {"planned": False, "delivered": True, "checks": {"ci_first_try": False}, "mutation": None, "start": None, "end": None, "rework_loops": 2},
        ]
        s = summary(rows)
        self.assertEqual((s["planned"], s["delivered_planned"], s["delivered_unplanned"]), (2, 1, 1))
        self.assertEqual(s["ci_first_try_rate"], 0.5)
        self.assertEqual(s["mutation_mean"], 0.9)
        self.assertEqual(s["rework_total"], 2)

    def test_render_marks_unknown(self):
        rows = load()
        self.assertIn("n/a", markdown(rows, summary(rows)))
        self.assertTrue(svg(rows).startswith("<svg"))


if __name__ == "__main__":
    unittest.main()
