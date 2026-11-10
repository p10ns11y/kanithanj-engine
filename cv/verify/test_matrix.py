#!/usr/bin/env python3
"""City/role matrix: example persona only, public titles, four cities."""
from __future__ import annotations

import json
import os
import tempfile
import unittest
from pathlib import Path

from matrix import apply_row, assert_fixture_sources, load_json, privacy_problems, require_all_gates

REPO = Path(__file__).resolve().parents[2]
ROWS = REPO / "cv/fixtures/matrix/rows.json"


class MatrixTests(unittest.TestCase):
    def test_three_release_templates(self) -> None:
        from matrix import DEFAULT_TEMPLATES, templates_for

        spec = load_json(ROWS)
        self.assertEqual(templates_for(spec), list(DEFAULT_TEMPLATES))

    def test_four_public_cities_and_roles(self) -> None:
        spec = load_json(ROWS)
        cities = [r["city"] for r in spec["rows"]]
        self.assertEqual(cities, ["Stockholm", "Berlin", "London", "Remote EU"])
        roles = {r["role"] for r in spec["rows"]}
        self.assertIn("Forward Deployed Engineer", roles)
        self.assertIn("Staff Software Engineer", roles)
        self.assertIn("Software Engineer, Identity and Access Management", roles)
        self.assertIn("Senior Software Engineer", roles)

    def test_overlay_changes_location_headline_and_summary(self) -> None:
        spec = load_json(ROWS)
        base = load_json(REPO / spec["base"])
        row = spec["rows"][0]
        data = apply_row(base, row)
        self.assertEqual(data["person"]["name"], "Alex Example")
        self.assertEqual(data["person"]["location"], "Stockholm, Sweden")
        self.assertEqual(data["person"]["headline"], "Forward Deployed Engineer")
        self.assertIn("Stockholm", data["summary"]["default"])
        self.assertIn("{{w}}", data["summary"]["default"])
        self.assertEqual(base["person"]["location"], "Example City, EX")

    def test_every_row_stays_on_the_example_persona(self) -> None:
        spec = load_json(ROWS)
        base = load_json(REPO / spec["base"])
        for row in spec["rows"]:
            data = apply_row(base, row)
            self.assertEqual(privacy_problems(data), [], row["id"])
            self.assertNotIn("phone", data["person"])

    def test_privacy_flags_a_non_example_email(self) -> None:
        data = {"person": {"name": "Alex Example", "email": "alex@not-example.org", "links": []}}
        self.assertTrue(any("example.com" in p for p in privacy_problems(data)))

    def test_privacy_flags_a_lookalike_host(self) -> None:
        data = {
            "person": {
                "name": "Alex Example",
                "email": "alex@example.com",
                "links": [{"url": "https://example.com.evil.org/x"}],
            }
        }
        self.assertTrue(any("url is not example.com" in p for p in privacy_problems(data)))

    def test_fixture_guard_accepts_repo_fixtures(self) -> None:
        saved = {k: os.environ.pop(k) for k in ("KANITHANJ_CV_CLAIMS", "CV_DATA") if k in os.environ}
        try:
            assert_fixture_sources(REPO, ROWS)
        finally:
            os.environ.update(saved)

    def test_fixture_guard_rejects_claims_outside_fixtures(self) -> None:
        saved = {k: os.environ.get(k) for k in ("KANITHANJ_CV_CLAIMS", "CV_DATA")}
        os.environ.pop("CV_DATA", None)
        with tempfile.NamedTemporaryFile(prefix="claims-", suffix=".md") as fh:
            os.environ["KANITHANJ_CV_CLAIMS"] = fh.name
            try:
                with self.assertRaises(SystemExit) as ctx:
                    assert_fixture_sources(REPO, ROWS)
                self.assertIn("claims", str(ctx.exception))
            finally:
                for key, value in saved.items():
                    if value is None:
                        os.environ.pop(key, None)
                    else:
                        os.environ[key] = value

    def test_fixture_guard_rejects_profile_outside_fixtures(self) -> None:
        saved = {k: os.environ.pop(k) for k in ("KANITHANJ_CV_CLAIMS", "CV_DATA") if k in os.environ}
        try:
            with tempfile.TemporaryDirectory() as raw:
                repo = Path(raw)
                fixtures = repo / "cv/fixtures"
                fixtures.mkdir(parents=True)
                (fixtures / "cv-claims.md").write_text("claimed\n")
                outside = repo / "secret-profile.json"
                outside.write_text("{}\n")
                rows = fixtures / "matrix"
                rows.mkdir()
                rows_path = rows / "rows.json"
                rows_path.write_text(json.dumps({"base": str(outside), "rows": []}) + "\n")
                with self.assertRaises(SystemExit) as ctx:
                    assert_fixture_sources(repo, rows_path)
                self.assertIn("profile", str(ctx.exception))
        finally:
            os.environ.update(saved)

    def test_all_gates_required(self) -> None:
        with tempfile.TemporaryDirectory() as raw:
            report = Path(raw) / "verify.json"
            report.write_text(json.dumps({"checks": [{"gate": "G1", "status": "PASS"}]}) + "\n")
            bad = require_all_gates(report, "row")
            self.assertTrue(any("G11" in item for item in bad))


if __name__ == "__main__":
    unittest.main()
