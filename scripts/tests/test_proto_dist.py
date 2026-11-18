"""The prototype's documented directory is the one vite writes."""
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]


class ProtoDist(unittest.TestCase):
    def test_readme_serves_proto_dist_from_the_lab(self):
        text = (ROOT / "surfaces/lab/README.md").read_text()
        # vite's root is the proto folder, so --outDir dist is surfaces/lab/proto/dist, not surfaces/lab/dist.
        self.assertIn("surfaces/lab/proto/dist", text)
        self.assertIn("cd surfaces/lab", text)
        self.assertIn("-d proto/dist", text)
        self.assertNotIn("-d dist 8831", text)


if __name__ == "__main__":
    unittest.main()
