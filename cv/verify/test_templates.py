#!/usr/bin/env python3
"""Every shipped CV template passes layout gates on the release fixture."""
from __future__ import annotations

import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from verify import gate_g3, gate_g4, mm_bounds_from_probes, typst_query

CV = Path(__file__).resolve().parents[1]
RELEASE = "fixtures/cv.release.json"
TEMPLATES = ("ledger", "editorial", "compact-modern")


@unittest.skipUnless(shutil.which("typst"), "needs typst")
class TemplateReleaseProbeTests(unittest.TestCase):
    def test_g3_g4_pass_on_release_fixture(self) -> None:
        for template in TEMPLATES:
            with self.subTest(template=template):
                typ = CV / "templates" / template / "main.typ"
                probes = typst_query(typ, CV, RELEASE, "SI", template)
                bounds = mm_bounds_from_probes(probes)
                self.assertEqual(gate_g3(probes)["status"], "PASS", gate_g3(probes))
                self.assertEqual(gate_g4(probes, bounds)["status"], "PASS", gate_g4(probes, bounds))


@unittest.skipUnless(shutil.which("typst") and shutil.which("pdftotext"), "needs typst and pdftotext")
class TemplateReleaseFullVerifyTests(unittest.TestCase):
    def test_all_gates_pass_on_release_fixture(self) -> None:
        data = CV / RELEASE
        claims = CV / "fixtures/cv-claims.md"
        verify_py = Path(__file__).resolve().parent / "verify.py"
        for template in TEMPLATES:
            with self.subTest(template=template):
                with tempfile.TemporaryDirectory() as raw:
                    pdf = Path(raw) / "cv.pdf"
                    report = Path(raw) / "verify.json"
                    compile_cmd = [
                        "typst",
                        "compile",
                        str(CV / "templates" / template / "main.typ"),
                        str(pdf),
                        "--root",
                        str(CV),
                        "--font-path",
                        str(CV / "fonts"),
                        "--ignore-system-fonts",
                        "--input",
                        f"data={RELEASE}",
                        "--input",
                        "w=SI",
                    ]
                    if template == "compact-modern":
                        compile_cmd += ["--input", "tokens=compact-modern/tokens.typ"]
                    subprocess.run(compile_cmd, check=True, cwd=CV.parent)
                    subprocess.run(
                        [
                            "python3",
                            str(verify_py),
                            "--data",
                            str(data),
                            "--pdf",
                            str(pdf),
                            "--template",
                            template,
                            "--report",
                            str(report),
                            "--claims",
                            str(claims),
                            "--w",
                            "SI",
                        ],
                        check=True,
                        cwd=CV.parent,
                    )
                    checks = json.loads(report.read_text())["checks"]
                    fails = [c for c in checks if c["status"] != "PASS"]
                    self.assertEqual(fails, [], fails)


if __name__ == "__main__":
    unittest.main()
