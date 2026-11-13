"""Offline Opportunity Finder demo: local fonts, Minicharts notice, no Google Fonts."""
import os
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DEMO = ROOT / "demo" / "opportunity-finder"


class OpportunityFinderDemo(unittest.TestCase):
    def test_index_is_offline_and_names_the_fixture(self):
        text = (DEMO / "index.html").read_text(encoding="utf-8")
        self.assertNotIn("fonts.googleapis.com", text)
        self.assertNotIn("fonts.gstatic.com", text)
        self.assertIn("fonts/fonts.css", text)
        self.assertIn("Minicharts", text)
        self.assertIn("April Zhu", text)
        self.assertIn("vendor/minicharts/LICENSE", text)
        self.assertIn("never submits", text)
        self.assertIn("fixture", text.lower())
        self.assertIn("Senior Full-stack Engineer", text)
        self.assertNotIn("tiny" + "charts", text.lower())

    def test_bundled_fonts_exist(self):
        fonts = DEMO / "fonts"
        for name in [
            "YoungSerif-Regular.woff2",
            "Gaegu-Regular.woff2",
            "Gaegu-Bold.woff2",
            "DMSans-Regular.woff2",
            "DMSans-Medium.woff2",
            "DMSans-SemiBold.woff2",
            "OFL-YoungSerif.txt",
            "OFL-Gaegu.txt",
            "OFL-DMSans.txt",
            "fonts.css",
        ]:
            path = fonts / name
            self.assertTrue(path.is_file(), name)
            self.assertGreater(path.stat().st_size, 100, name)
        for woff in fonts.glob("*.woff2"):
            self.assertTrue(woff.read_bytes().startswith(b"wOF2"), woff.name)

    def test_shortlist_is_a_fixture_report(self):
        import json
        data = json.loads((DEMO / "shortlist.json").read_text(encoding="utf-8"))
        self.assertEqual(data["source"], "fixture")
        self.assertEqual(data["n"], 9)
        for row in data["rows"]:
            self.assertIsNotNone(row["score"])
            self.assertIn("score ", row["why"])
            self.assertIsInstance(row["gaps"], list)


if __name__ == "__main__":
    unittest.main()
