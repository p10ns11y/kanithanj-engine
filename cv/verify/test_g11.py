#!/usr/bin/env python3
"""G11: name and email in the top of page 1; no ink in the 3mm page edge."""
from __future__ import annotations

import inspect
import unittest
from pathlib import Path

import verify


class G11Tests(unittest.TestCase):
    def test_top_requires_name_and_email(self) -> None:
        text = "Alex Example\nStaff Software Engineer\nExample City, EX · alex@example.com"
        self.assertEqual(
            verify.top_contact_problems(text, "Alex Example", "alex@example.com"),
            [],
        )
        self.assertIn("name missing", verify.top_contact_problems("nope", "Alex Example", "alex@example.com")[0])
        self.assertIn("email missing", verify.top_contact_problems("Alex Example", "Alex Example", "alex@example.com")[0])
        empty = verify.top_contact_problems("anything at all", "", "")
        self.assertTrue(any("name missing" in p for p in empty))
        self.assertTrue(any("email missing" in p for p in empty))

    def test_name_probe_must_sit_in_the_top_quarter(self) -> None:
        probes = [{"kind": "name", "y-pt": 40.0, "page": 1}]
        self.assertEqual(verify.name_probe_problems(probes), [])
        low = [{"kind": "name", "y-pt": 500.0, "page": 1}]
        self.assertTrue(verify.name_probe_problems(low)[0].startswith("name probe"))

    def test_edge_ink_detects_a_dark_margin_pixel(self) -> None:
        w, h, m = 40, 40, 3
        rgb = bytearray([255] * (w * h * 3))
        self.assertEqual(verify.edge_ink_count(w, h, bytes(rgb), m), 0)
        # black pixel at (1,1), inside the 3px margin
        o = (1 * w + 1) * 3
        rgb[o : o + 3] = b"\x00\x00\x00"
        self.assertEqual(verify.edge_ink_count(w, h, bytes(rgb), m), 1)
        # black pixel at the centre is content, not an edge
        rgb = bytearray([255] * (w * h * 3))
        o = (20 * w + 20) * 3
        rgb[o : o + 3] = b"\x00\x00\x00"
        self.assertEqual(verify.edge_ink_count(w, h, bytes(rgb), m), 0)

    def test_ppm_roundtrip(self) -> None:
        import tempfile

        w, h = 2, 1
        rgb = b"\xff\x00\x00\x00\xff\x00"
        with tempfile.TemporaryDirectory() as td:
            path = Path(td) / "t.ppm"
            verify.write_ppm(path, w, h, rgb)
            ww, hh, got = verify.read_ppm(path)
            self.assertEqual((ww, hh, got), (w, h, rgb))

    def test_golden_tolerance(self) -> None:
        a = bytes([255] * 30)
        b = bytearray(a)
        # change one pixel (3 bytes) out of 10
        b[0:3] = b"\x00\x00\x00"
        ratio = verify.pixel_diff_ratio(2, 5, a, bytes(b), slop=8)
        self.assertAlmostEqual(ratio, 0.1)
        self.assertTrue(verify.golden_ok(ratio, 0.15))
        self.assertFalse(verify.golden_ok(ratio, 0.05))

    def test_main_runs_g11(self) -> None:
        src = inspect.getsource(verify.main)
        self.assertIn("gate_g11", src)
        self.assertIn('"G11"', src)


if __name__ == "__main__":
    unittest.main()
