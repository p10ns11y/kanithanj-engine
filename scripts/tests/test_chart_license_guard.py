"""chart-license-guard.py fails when a banned skill's output is planted in a tree."""
import os
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPTS = os.path.dirname(HERE)
GUARD = os.path.join(SCRIPTS, "chart-license-guard.py")
ROOT = os.path.dirname(SCRIPTS)


def git(cwd, *args):
    return subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, check=True)


class ChartLicenseGuard(unittest.TestCase):
    def test_repo_is_clean(self):
        r = subprocess.run([sys.executable, GUARD], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("hits 0", r.stdout)

    def test_flags_a_planted_file(self):
        d = tempfile.mkdtemp()
        git(d, "init")
        git(d, "config", "user.email", "dev@example.com")
        git(d, "config", "user.name", "Example")
        planted = os.path.join(d, "chart.html")
        with open(planted, "w", encoding="utf-8") as f:
            f.write("copied " + "tiny" + "charts" + " output\n")
        git(d, "add", "chart.html")
        r = subprocess.run([sys.executable, GUARD, "--root", d], capture_output=True, text=True)
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("chart.html", r.stdout)


if __name__ == "__main__":
    unittest.main()
