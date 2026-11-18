"""The public README links the browser replay."""
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]


class ReadmeBrowser(unittest.TestCase):
    def test_links_the_lab_on_8831(self):
        text = (ROOT / "README.md").read_text()
        self.assertIn("surfaces/lab/README.md", text)
        self.assertIn("8831", text)


if __name__ == "__main__":
    unittest.main()
