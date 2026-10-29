#!/usr/bin/env python3
"""G9: no phone number or template leftovers in the rendered CV text."""
from __future__ import annotations

import unittest

from verify import gate_g9_text


class G9Tests(unittest.TestCase):
    def test_fails_on_swedish_mobile(self) -> None:
        self.assertEqual(gate_g9_text("Stockholm · me@x.se · 070-123 45 67")["status"], "FAIL")

    def test_fails_on_international_number(self) -> None:
        self.assertEqual(gate_g9_text("+46 70 123 45 67")["status"], "FAIL")

    def test_fails_on_template_leftover(self) -> None:
        self.assertEqual(gate_g9_text("Built {{w}} flows")["status"], "FAIL")

    def test_passes_on_dates_and_links(self) -> None:
        text = "Oct 2021 – Dec 2022\n2019 - 2021\ngithub.com/p10ns11y · doi 10.1109/ACCESS.2020.1234567"
        self.assertEqual(gate_g9_text(text)["status"], "PASS", gate_g9_text(text))


if __name__ == "__main__":
    unittest.main()
