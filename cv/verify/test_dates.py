#!/usr/bin/env python3
"""Year-only dates and ongoing roles render and verify like month dates."""
from __future__ import annotations

import unittest

from verify import DATE_TAIL, ym


class DateTests(unittest.TestCase):
    def test_ym_month(self) -> None:
        self.assertEqual(ym("2014-09"), "Sep 2014")

    def test_ym_year_only(self) -> None:
        self.assertEqual(ym("2014"), "2014")

    def test_g6_whitelists_present_tail(self) -> None:
        self.assertTrue(DATE_TAIL.search("Independent Engineer        Dec 2024 – Present"))

    def test_g6_still_whitelists_year_tail(self) -> None:
        self.assertTrue(DATE_TAIL.search("Example Corp        Jan 2020 – Dec 2022"))


if __name__ == "__main__":
    unittest.main()
