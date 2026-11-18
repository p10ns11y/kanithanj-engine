"""lab-demo keeps its children alive after the parent shell closes."""
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]


class LabDemoDetach(unittest.TestCase):
    def test_setsid_and_a_log_file(self):
        sh = (ROOT / "scripts/lab-demo.sh").read_text()
        self.assertIn("setsid", sh)
        self.assertIn("lab-demo.log", sh)
        self.assertNotIn("exec node", sh)


if __name__ == "__main__":
    unittest.main()
