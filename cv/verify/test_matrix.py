#!/usr/bin/env python3
"""City/role matrix: example persona only, public titles, four cities."""
from __future__ import annotations

import json
import unittest
from pathlib import Path

from matrix import apply_row, load_json, privacy_problems

REPO = Path(__file__).resolve().parents[2]
ROWS = REPO / "cv/fixtures/matrix/rows.json"


class MatrixTests(unittest.TestCase):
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


if __name__ == "__main__":
    unittest.main()
