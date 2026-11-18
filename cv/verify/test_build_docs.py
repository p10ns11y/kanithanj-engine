"""The CV build documents a venv and the requirements file it installs."""
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
DOC = ROOT / "cv" / "SINGLE-SOURCE.md"
MAKE = ROOT / "Makefile"
REQ = ROOT / "contract" / "check" / "requirements.txt"


class BuildDocs(unittest.TestCase):
    def test_venv_step_names_the_requirements_file(self):
        text = DOC.read_text()
        self.assertIn("python3 -m venv .venv", text)
        self.assertIn(".venv/bin/pip install -r contract/check/requirements.txt", text)
        self.assertIn("make cv", text)
        make = MAKE.read_text()
        self.assertIn("python3 -m venv .venv", make)
        self.assertIn("contract/check/requirements.txt", make)
        req = REQ.read_text()
        self.assertIn("jsonschema", req)


if __name__ == "__main__":
    unittest.main()
