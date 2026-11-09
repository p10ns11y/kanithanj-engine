#!/usr/bin/env python3
"""Unit tests for layout gate failure detection (G1–G4, G6)."""
from __future__ import annotations

import json
import re
import subprocess
import tempfile
import unittest
from pathlib import Path

from verify import (
    LINE_PT,
    gate_g1,
    gate_g2,
    gate_g3,
    gate_g4,
    gate_g6,
    line_pt_from_tokens,
    mm_bounds_from_probes,
    typst_query,
)

MM_TO_PT = 72.0 / 25.4
REPO = Path(__file__).resolve().parents[2]
CV_ROOT = REPO / "cv"


def sample_bounds() -> dict:
    return {
        "left": 15 * MM_TO_PT,
        "right": 195 * MM_TO_PT,
        "top": 17 * MM_TO_PT,
        "bottom": 280 * MM_TO_PT,
        "column": 180 * MM_TO_PT,
    }


class GateFailureTests(unittest.TestCase):
    def test_g1_fails_when_probe_outside_content_box(self) -> None:
        bounds = sample_bounds()
        probes = [
            {
                "kind": "layout-bounds",
                "content-left-mm": 15,
                "content-right-mm": 195,
                "content-top-mm": 17,
                "content-bottom-mm": 280,
                "column-width-mm": 180,
            },
            {"kind": "name", "id": "outside", "page": 1, "x-pt": 10.0, "y-pt": 200.0},
        ]
        result = gate_g1(probes, bounds)
        self.assertEqual(result["status"], "FAIL")
        self.assertEqual(result["gate"], "G1")

    def test_g1_layout_fixture_matches_gate(self) -> None:
        layout = json.loads((CV_ROOT / "fixtures/layout.break-g1.json").read_text())
        bounds = sample_bounds()
        result = gate_g1(layout, bounds)
        self.assertEqual(result["status"], "FAIL")

    def test_g3_fails_on_break_fixture(self) -> None:
        layout = json.loads((CV_ROOT / "fixtures/layout.break-g3.json").read_text())
        result = gate_g3(layout)
        self.assertEqual(result["status"], "FAIL")
        self.assertEqual(result["gate"], "G3")

    def test_g3_passes_on_release_probes(self) -> None:
        probes = typst_query(
            CV_ROOT / "templates/ledger/main.typ",
            CV_ROOT,
            "fixtures/cv.release.json",
            "SI",
        )
        result = gate_g3(probes)
        self.assertEqual(result["status"], "PASS")

    def test_g4_fails_on_break_fixture(self) -> None:
        layout = json.loads((CV_ROOT / "fixtures/layout.break-g4.json").read_text())
        bounds = mm_bounds_from_probes(layout)
        result = gate_g4(layout, bounds)
        self.assertEqual(result["status"], "FAIL")
        self.assertEqual(result["gate"], "G4")

    def test_g4_passes_on_release_probes(self) -> None:
        probes = typst_query(
            CV_ROOT / "templates/ledger/main.typ",
            CV_ROOT,
            "fixtures/cv.release.json",
            "SI",
        )
        bounds = mm_bounds_from_probes(probes)
        result = gate_g4(probes, bounds)
        self.assertEqual(result["status"], "PASS")

    def test_g4_keeps_two_publications_from_the_same_year(self) -> None:
        probes = typst_query(
            CV_ROOT / "templates/ledger/main.typ",
            CV_ROOT,
            "fixtures/cv.release.json",
            "SI",
        )
        ids = [p["id"] for p in probes if p.get("kind") == "para-start" and str(p.get("id", "")).startswith("pub-")]
        self.assertEqual(len(ids), len(set(ids)))
        year_2023 = [i for i in ids if i.endswith("-2023")]
        self.assertGreaterEqual(len(year_2023), 2, ids)
        bounds = sample_bounds()
        widow = {
            "kind": "para-end",
            "id": "pub-1-2023",
            "page": 2,
            "x-pt": 42.5,
            "y-pt": bounds["top"] + 0.5 * LINE_PT,
        }
        synthetic = [
            {"kind": "para-start", "id": "pub-0-2023", "page": 1, "x-pt": 42.5, "y-pt": 200.0},
            {"kind": "para-end", "id": "pub-0-2023", "page": 1, "x-pt": 42.5, "y-pt": 220.0},
            {"kind": "para-start", "id": "pub-1-2023", "page": 1, "x-pt": 42.5, "y-pt": 400.0},
            widow,
        ]
        result = gate_g4(synthetic, bounds)
        self.assertEqual(result["status"], "FAIL")
        self.assertIn("pub-1-2023", result["detail"])
        self.assertNotIn("pub-0-2023", result["detail"])

    def test_g4_line_height_comes_from_tokens(self) -> None:
        tokens = CV_ROOT / "templates" / "tokens.typ"
        self.assertAlmostEqual(LINE_PT, line_pt_from_tokens(tokens))
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "tokens.typ"
            path.write_text("#let scale = (\n  base: 9pt,\n)\n#let leading = 2\n")
            self.assertAlmostEqual(line_pt_from_tokens(path), 18.0)

    def test_publication_list_spacing_matches_ledger(self) -> None:
        work = Path(tempfile.mkdtemp())
        pdf = work / "release.pdf"
        subprocess.run(
            [
                "typst",
                "compile",
                str(CV_ROOT / "templates/ledger/main.typ"),
                str(pdf),
                "--root",
                str(CV_ROOT),
                "--font-path",
                str(CV_ROOT / "fonts"),
                "--ignore-system-fonts",
                "--input",
                "data=fixtures/cv.release.json",
                "--input",
                "w=SI",
            ],
            check=True,
            cwd=REPO,
        )
        bbox = subprocess.run(["pdftotext", "-bbox", str(pdf), "-"], check=True, capture_output=True, text=True)
        pages = bbox.stdout.split("<page ")
        rows: dict[float, str] = {}
        for m in re.finditer(r'yMin="([\d.]+)".*?>([^<]+)', pages[2]):
            y = round(float(m.group(1)), 2)
            rows.setdefault(y, "")
            if not rows[y]:
                rows[y] = m.group(2)
        bullets = sorted(y for y, word in rows.items() if word == "•")
        self.assertEqual(len(bullets), 11)
        self.assertAlmostEqual(bullets[0], 78.35, delta=0.4)
        gaps = [round(b - a, 2) for a, b in zip(bullets, bullets[1:])]
        for gap in gaps:
            self.assertAlmostEqual(gap, 20.98, delta=0.4)

    def test_g2_fails_when_link_box_exceeds_column(self) -> None:
        bounds = sample_bounds()
        probes = [
            {
                "kind": "box-width",
                "id": "link-wide",
                "page": 1,
                "width-pt": bounds["column"] + 50.0,
            }
        ]
        result = gate_g2(probes, bounds)
        self.assertEqual(result["status"], "FAIL")
        self.assertEqual(result["gate"], "G2")

    def test_g6_fails_on_break_fixture_pdf(self) -> None:
        data = CV_ROOT / "fixtures/cv.break-g6.json"
        work = Path(tempfile.mkdtemp())
        pdf = work / "g6.pdf"
        subprocess.run(
            [
                "typst",
                "compile",
                str(CV_ROOT / "templates/ledger/main.typ"),
                str(pdf),
                "--root",
                str(CV_ROOT),
                "--input",
                "data=fixtures/cv.break-g6.json",
                "--input",
                "w=SI",
            ],
            check=True,
            cwd=REPO,
        )
        result = gate_g6(pdf)
        self.assertEqual(result["status"], "FAIL")
        self.assertEqual(result["gate"], "G6")


if __name__ == "__main__":
    unittest.main()
