#!/usr/bin/env python3
"""Font pinning: verify's typst query must use only the vendored cv/fonts."""
from __future__ import annotations

import unittest
from pathlib import Path

from verify import check_font_warnings, font_args


class FontPinTests(unittest.TestCase):
    def test_font_args_pin_vendored_dir(self) -> None:
        a = font_args(Path("/r/cv"))
        self.assertIn("--ignore-system-fonts", a)
        self.assertEqual(a[a.index("--font-path") + 1], "/r/cv/fonts")

    def test_unknown_font_warning_raises(self) -> None:
        with self.assertRaisesRegex(RuntimeError, "unknown font family"):
            check_font_warnings("warning: unknown font family: ibm plex sans")
        check_font_warnings("")


if __name__ == "__main__":
    unittest.main()
