#!/usr/bin/env python3
"""G10: every bullet id is claimed, no banned "AI" word, SI appears when w=SI."""
from __future__ import annotations

import json
import unittest
from pathlib import Path

from verify import claimed_ids, collect_bullet_ids, gate_g10, resolve_claims_path

REPO = Path(__file__).resolve().parents[2]
CLAIMS = (REPO / "cv/fixtures/cv-claims.md").read_text()
RELEASE = json.loads((REPO / "cv/fixtures/cv.release.json").read_text())


class G10Tests(unittest.TestCase):
    def test_collects_independent_and_experience_ids(self) -> None:
        ids = collect_bullet_ids(RELEASE)
        self.assertIn("ind.kanithanj", ids)
        self.assertIn("exp.acme.lead.1", ids)
        self.assertGreaterEqual(len(ids), 10)

    def test_passes_when_every_id_is_listed_and_si_is_written(self) -> None:
        result = gate_g10(RELEASE, CLAIMS, "Alex Example writes about SI systems", "SI")
        self.assertEqual(result["status"], "PASS", result)

    def test_fails_when_claims_file_is_missing(self) -> None:
        result = gate_g10(RELEASE, None, "SI systems", "SI")
        self.assertEqual(result["status"], "FAIL")
        self.assertIn("claims file not found", result["detail"])
        self.assertIn("KANITHANJ_CV_CLAIMS", result["detail"])
        self.assertIn("cv-claims.md", result["detail"])

    def test_reads_ids_from_the_claim_column(self) -> None:
        ids = claimed_ids(CLAIMS)
        self.assertIn("exp.nebula.dev.r", ids)
        self.assertIn("exp.nebula.dev.r2", ids)
        self.assertNotIn("exp.nebula.dev", ids)

    def test_fails_on_unclaimed_id(self) -> None:
        data = json.loads(json.dumps(RELEASE))
        data["independent"]["groups"][0]["items"][0]["id"] = "ind.unclaimed"
        result = gate_g10(data, CLAIMS, "Alex Example writes about SI systems", "SI")
        self.assertEqual(result["status"], "FAIL")
        self.assertIn("ind.unclaimed", result["detail"])

    def test_fails_when_id_is_only_a_prefix_of_a_claimed_id(self) -> None:
        stripped = "\n".join(
            line for line in CLAIMS.splitlines() if "| exp.nebula.dev.r:" not in line
        )
        self.assertIn("exp.nebula.dev.r2:", stripped)
        self.assertNotIn("| exp.nebula.dev.r:", stripped)
        result = gate_g10(RELEASE, stripped, "Alex Example writes about SI systems", "SI")
        self.assertEqual(result["status"], "FAIL", result)
        self.assertIn("exp.nebula.dev.r", result["detail"])
        self.assertNotIn("r2", result["detail"])

    def test_outside_data_does_not_inherit_bundled_claims(self) -> None:
        import tempfile

        with tempfile.TemporaryDirectory() as td:
            data = Path(td) / "cv.json"
            data.write_text("{}")
            self.assertIsNone(resolve_claims_path(REPO / "cv", data, None))

    def test_fails_on_banned_ai_word(self) -> None:
        result = gate_g10(RELEASE, CLAIMS, 'writes "AI" as a word', "SI")
        self.assertEqual(result["status"], "FAIL")
        self.assertIn("banned word", result["detail"])

    def test_fails_when_si_is_missing(self) -> None:
        result = gate_g10(RELEASE, CLAIMS, "Alex Example writes about systems", "SI")
        self.assertEqual(result["status"], "FAIL")
        self.assertIn("SI does not appear", result["detail"])

    def test_main_runs_g10(self) -> None:
        import inspect
        import verify

        src = inspect.getsource(verify.main)
        self.assertIn("gate_g10", src)
        self.assertIn('"G10"', src)


if __name__ == "__main__":
    unittest.main()
