#!/usr/bin/env python3
"""G9: no phone number or template leftovers in the rendered CV text."""
from __future__ import annotations

import unittest

from verify import gate_g9_text


class G9Tests(unittest.TestCase):
    # fictional numbers only: the unassigned +99 / (099) ranges used elsewhere in the repo
    def test_fails_on_national_number(self) -> None:
        self.assertEqual(gate_g9_text("Sampletown · a@example.test · 099-123 45 67")["status"], "FAIL")

    def test_fails_on_international_number(self) -> None:
        self.assertEqual(gate_g9_text("+99 70 123 45 67")["status"], "FAIL")

    def test_fails_on_compact_and_dotted_numbers(self) -> None:
        for t in ("+99701234567", "0991234567", "099.123.45.67"):
            self.assertEqual(gate_g9_text(f"call {t}")["status"], "FAIL", t)

    def test_passes_on_counts(self) -> None:
        self.assertEqual(gate_g9_text("served 12 345 678 users")["status"], "PASS")

    def test_main_runs_g9(self) -> None:
        import inspect
        import verify
        src = inspect.getsource(verify.main)
        self.assertIn("gate_g9(pdf)", src)
        self.assertIn('"G9"', src)

    def test_fails_on_template_leftover(self) -> None:
        self.assertEqual(gate_g9_text("Built {{w}} flows")["status"], "FAIL")

    def test_passes_on_dates_and_links(self) -> None:
        text = "Oct 2021 – Dec 2022\n2019 - 2021\ngithub.com/p10ns11y · doi 10.1109/ACCESS.2020.1234567"
        self.assertEqual(gate_g9_text(text)["status"], "PASS", gate_g9_text(text))


if __name__ == "__main__":
    unittest.main()
