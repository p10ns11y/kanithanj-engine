#!/usr/bin/env python3
"""{{w}} is filled in every body text, not only the summary."""
from __future__ import annotations

import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

CV = Path(__file__).resolve().parents[1]


def render_text(data: dict, w: str = "SI") -> str:
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        shutil.copytree(CV / "templates", root / "templates")
        (root / "data.json").write_text(json.dumps(data))
        pdf = root / "cv.pdf"
        subprocess.run(
            ["typst", "compile", "--root", str(root), "--font-path", str(CV / "fonts"),
             "--ignore-system-fonts", "--input", "data=data.json", "--input", f"w={w}",
             str(root / "templates" / "ledger" / "main.typ"), str(pdf)],
            check=True, capture_output=True)
        return subprocess.run(["pdftotext", str(pdf), "-"], check=True, capture_output=True, text=True).stdout


@unittest.skipUnless(shutil.which("typst") and shutil.which("pdftotext"), "needs typst and pdftotext")
class WFillTests(unittest.TestCase):
    def setUp(self) -> None:
        self.data = json.loads((CV / "fixtures" / "cv.release.json").read_text())

    def test_fills_w_in_experience_bullet(self) -> None:
        self.data["experience"][0]["bullets"][0]["text"] = "Built {{w}} review flows for teams."
        text = render_text(self.data)
        self.assertNotIn("{{", text)
        self.assertIn("Built SI review flows", text)

    def test_fills_w_in_independent_item(self) -> None:
        ind = self.data["independent"]
        items = ind["groups"][0]["items"] if "groups" in ind else ind["items"]
        items[0]["text"] = "Shipped {{w}} plugins for editors."
        text = render_text(self.data)
        self.assertNotIn("{{", text)
        self.assertIn("Shipped SI plugins", text)


if __name__ == "__main__":
    unittest.main()
