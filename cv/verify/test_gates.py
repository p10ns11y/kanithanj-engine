#!/usr/bin/env python3
"""Unit tests for layout gate failure detection (G1–G4, G6)."""
from __future__ import annotations

import json
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from verify import gate_g1, gate_g2, gate_g3, gate_g4, gate_g6, mm_bounds_from_probes, typst_query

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
        summary_end = next(p for p in probes if p.get("kind") == "para-end" and p.get("id") == "summary")
        skills = next(p for p in probes if p.get("kind") == "section-head" and p.get("id") == "Skills")
        self.assertEqual(summary_end["page"], skills["page"])
        self.assertLess(summary_end["y-pt"], skills["y-pt"])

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
        bounds = mm_bounds_from_probes(probes)
        box = next(p["line-box-pt"] for p in probes if p.get("kind") == "layout-bounds")
        synthetic = [p for p in probes if p.get("kind") == "layout-bounds"] + [
            {"kind": "para-start", "id": "pub-0-2023", "page": 1, "x-pt": 42.5, "y-pt": 200.0},
            {"kind": "para-end", "id": "pub-0-2023", "page": 1, "x-pt": 42.5, "y-pt": 220.0},
            {"kind": "para-start", "id": "pub-1-2023", "page": 1, "x-pt": 42.5, "y-pt": 400.0},
            {
                "kind": "para-end",
                "id": "pub-1-2023",
                "page": 2,
                "x-pt": 42.5,
                "y-pt": bounds["top"] + box,
            },
        ]
        result = gate_g4(synthetic, bounds)
        self.assertEqual(result["status"], "FAIL")
        self.assertIn("pub-1-2023: 1 line(s) after page break", result["detail"])
        self.assertNotIn("pub-0-2023", result["detail"])

    def test_g4_duplicate_id_fails(self) -> None:
        bounds = sample_bounds()
        probes = [
            {"kind": "layout-bounds", "line-pitch-pt": 20.98, "line-box-pt": 6.98},
            {"kind": "para-start", "id": "pub-0", "page": 1, "x-pt": 42.5, "y-pt": 80.0},
            {"kind": "para-start", "id": "pub-0", "page": 1, "x-pt": 42.5, "y-pt": 120.0},
            {"kind": "para-end", "id": "pub-0", "page": 1, "x-pt": 42.5, "y-pt": 90.0},
        ]
        result = gate_g4(probes, bounds)
        self.assertEqual(result["status"], "FAIL")
        self.assertIn("duplicate para id pub-0", result["detail"])

    def test_g4_end_without_start_fails(self) -> None:
        bounds = sample_bounds()
        probes = [
            {"kind": "layout-bounds", "line-pitch-pt": 20.98, "line-box-pt": 6.98},
            {"kind": "para-end", "id": "summary", "page": 1, "x-pt": 42.5, "y-pt": 100.0},
        ]
        result = gate_g4(probes, bounds)
        self.assertEqual(result["status"], "FAIL")
        self.assertEqual(result["detail"], "missing para-start for summary")

    def test_g4_missing_pitch_fails_only_that_gate(self) -> None:
        bounds = sample_bounds()
        probes = [
            {"kind": "para-start", "id": "p", "page": 1, "x-pt": 42.5, "y-pt": 80.0},
            {"kind": "para-end", "id": "p", "page": 2, "x-pt": 42.5, "y-pt": 90.0},
        ]
        result = gate_g4(probes, bounds)
        self.assertEqual(result["status"], "FAIL")
        self.assertEqual(result["detail"], "line pitch missing from layout probes")
        self.assertEqual(gate_g1(probes, bounds)["status"], "PASS")

    def _ow_probes(self, fit: float, n: int, tail: str = "none") -> list[dict]:
        cmd = [
            "typst",
            "query",
            str(CV_ROOT / "fixtures/ow-lines.typ"),
            "<cv-probe>",
            "--field",
            "value",
            "--root",
            str(CV_ROOT),
            "--font-path",
            str(CV_ROOT / "fonts"),
            "--ignore-system-fonts",
            "--input",
            f"fit={fit}",
            "--input",
            f"n={n}",
        ]
        if tail != "none":
            cmd.extend(["--input", f"tail={tail}"])
        r = subprocess.run(cmd, check=True, capture_output=True, text=True, cwd=REPO)
        return json.loads(r.stdout)

    def _ow_lines(self, fit: float, n: int, pdf: Path) -> list[int]:
        subprocess.run(
            [
                "typst",
                "compile",
                str(CV_ROOT / "fixtures/ow-lines.typ"),
                str(pdf),
                "--root",
                str(CV_ROOT),
                "--font-path",
                str(CV_ROOT / "fonts"),
                "--ignore-system-fonts",
                "--input",
                f"fit={fit}",
                "--input",
                f"n={n}",
            ],
            check=True,
            cwd=REPO,
        )
        bbox = subprocess.run(["pdftotext", "-bbox", str(pdf), "-"], check=True, capture_output=True, text=True)
        counts = []
        for page in bbox.stdout.split("<page ")[1:]:
            counts.append(len(re.findall(r">alpha<", page)))
        return counts

    @unittest.skipUnless(shutil.which("typst"), "needs typst")
    def test_g4_one_line_split_fails_and_two_two_passes(self) -> None:
        top = 17 * MM_TO_PT
        orphan = self._ow_probes(27, 2)
        even = self._ow_probes(40, 4)
        orphan_bounds = {**sample_bounds(), "top": top, "bottom": top + 27}
        even_bounds = {**sample_bounds(), "top": top, "bottom": top + 40}
        failed = gate_g4(orphan, orphan_bounds)
        passed = gate_g4(even, even_bounds)
        self.assertEqual(failed["status"], "FAIL")
        self.assertIn("1 line(s) before page break", failed["detail"])
        self.assertIn("1 line(s) after page break", failed["detail"])
        self.assertEqual(passed["status"], "PASS")

    @unittest.skipUnless(shutil.which("typst") and shutil.which("pdftotext"), "needs typst and pdftotext")
    def test_ow_line_counts_are_one_one_and_two_two(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            one = self._ow_lines(27, 2, Path(tmp) / "one.pdf")
            two = self._ow_lines(40, 4, Path(tmp) / "two.pdf")
        self.assertEqual(one, [1, 1])
        self.assertEqual(two, [2, 2])

    @unittest.skipUnless(shutil.which("typst"), "needs typst")
    def test_g4_end_stays_when_a_heading_follows(self) -> None:
        beside = self._ow_probes(80, 2, tail="heading")
        start = next(p for p in beside if p.get("kind") == "para-start")
        end = next(p for p in beside if p.get("kind") == "para-end")
        head = next(p for p in beside if p.get("kind") == "section-head")
        pitch, box = next((p["line-pitch-pt"], p["line-box-pt"]) for p in beside if p.get("kind") == "layout-bounds")
        self.assertEqual(end["page"], start["page"])
        self.assertAlmostEqual(end["y-pt"], start["y-pt"] + pitch + box, places=2)
        self.assertLess(end["y-pt"], head["y-pt"])
        self.assertEqual(gate_g4(beside, sample_bounds())["status"], "PASS")

        moved = self._ow_probes(40, 2, tail="heading")
        start = next(p for p in moved if p.get("kind") == "para-start")
        end = next(p for p in moved if p.get("kind") == "para-end")
        head = next(p for p in moved if p.get("kind") == "section-head")
        self.assertEqual(end["page"], start["page"])
        self.assertEqual(head["page"], start["page"] + 1)
        self.assertEqual(gate_g4(moved, sample_bounds())["status"], "PASS")

    @unittest.skipUnless(shutil.which("pdftotext") and shutil.which("typst"), "needs typst and pdftotext")
    def test_publication_list_spacing_matches_line_pitch(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            pdf = Path(tmp) / "release.pdf"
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
            probes = typst_query(
                CV_ROOT / "templates/ledger/main.typ",
                CV_ROOT,
                "fixtures/cv.release.json",
                "SI",
            )
            pitch = round(next(p["line-pitch-pt"] for p in probes if p.get("kind") == "layout-bounds"), 2)
            pubs = json.loads((CV_ROOT / "fixtures/cv.release.json").read_text())["publications"]
            bbox = subprocess.run(["pdftotext", "-bbox", str(pdf), "-"], check=True, capture_output=True, text=True)
            page = bbox.stdout.split("<page ")[2]
            rows: dict[float, list[str]] = {}
            for m in re.finditer(r'yMin="([\d.]+)".*?>([^<]+)', page):
                rows.setdefault(round(float(m.group(1)), 2), []).append(m.group(2))
            ys = []
            for pub in pubs:
                needle = pub["title"][:28]
                hits = [y for y, words in rows.items() if needle in " ".join(words)]
                self.assertEqual(len(hits), 1, pub["title"])
                ys.append(hits[0])
            self.assertEqual(ys, sorted(ys))
            gaps = [round(b - a, 2) for a, b in zip(ys, ys[1:])]
            self.assertTrue(gaps)
            self.assertEqual(set(gaps), {pitch})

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

    @unittest.skipUnless(
        shutil.which("pdftotext") and shutil.which("pdfinfo"),
        "needs pdftotext and pdfinfo",
    )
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
