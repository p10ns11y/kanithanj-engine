"""Both AG-UI servers are described in one card, and the demo starts POST /agui."""
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]


class AguiDocs(unittest.TestCase):
    def test_one_card_names_both_servers(self):
        card = (ROOT / "docs/cards/29-agui.md").read_text()
        self.assertIn("GET /runs/", card)
        self.assertIn("POST /agui", card)
        for path in ("contract/README.md", "surfaces/lab/README.md"):
            self.assertIn("docs/cards/29-agui.md", (ROOT / path).read_text(), path)

    def test_lab_demo_starts_post_agui(self):
        sh = (ROOT / "scripts/lab-demo.sh").read_text()
        self.assertIn("kanithanj-mcp", sh)
        self.assertIn("--http", sh)
        self.assertIn("POST /agui", sh)


if __name__ == "__main__":
    unittest.main()
