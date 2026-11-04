"""check-top5.sh on the pinned 17 Oct fixture: the engine pick is pinned exactly, human overlap has a floor."""
import os, subprocess, unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BIN = os.environ.get("KANITHANJ_BIN", os.path.join(ROOT, "target", "debug", "kanithanj"))


@unittest.skipUnless(os.path.exists(BIN), "build kanithanj first")
class CheckTop5(unittest.TestCase):
    def run_check(self):
        return subprocess.run(["bash", os.path.join(ROOT, "scripts", "check-top5.sh")],
                              capture_output=True, text=True, env={**os.environ, "KANITHANJ_BIN": BIN})

    def test_pinned_fixture_reproduces_engine_pick_and_4_of_5_human_pick(self):
        r = self.run_check()
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("engine   match", r.stdout)
        self.assertIn("human    4 of 5 (floor 4)", r.stdout)


if __name__ == "__main__":
    unittest.main()
