"""apply_packs: start-date check, standing loader, and the redacting publish step. Synthetic data only."""
import json
import os
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPTS = os.path.dirname(HERE)
PKG = os.path.join(SCRIPTS, "apply_packs")
sys.path.insert(0, PKG)

import pack_check as pc  # noqa: E402
import publish as pub  # noqa: E402
import standing  # noqa: E402

FREE = "Available now; can start within two weeks of an offer"
# Built from parts so the repo scans never see a literal.
PHONE = "+" + "46 70 " + "123 45 67"
EMAIL = "alex.person" + "@" + "mailbox.org"
NAME = "Pera" + "manathan"
DOB = "3 March " + "1990"
BOX = "/work" + "space"
TOKEN = "gh" + "p_" + "A" * 30


def tmp_json(d):
    f = tempfile.NamedTemporaryFile("w", suffix=".json", delete=False)
    json.dump(d, f)
    f.close()
    return f.name


class StartDateCheck(unittest.TestCase):
    def hits(self, text, value):
        return [h[1] for h in pc.check(text, {"start_date": value})]

    def test_free_text_value_and_paraphrase_pass(self):
        text = (
            f"- Start date: {FREE}\n"
            "Notice period: Available immediately; I can start within two weeks of an offer.\n"
            "I am available from day one.\n"
            "I may start sooner if needed.\n"
        )
        self.assertEqual(self.hits(text, FREE), [])

    def test_by_agreement_passes(self):
        self.assertEqual(self.hits("- Start date: by agreement\nEarliest start: by agreement\n", "by agreement"), [])

    def test_concrete_date_against_free_text_fails(self):
        text = (
            "- Start date: I can start in early January 2027, after Christmas\n"
            "Available from 2027-01-04\n"
            "Notice-period option: fits an early-January start.\n"
        )
        self.assertEqual(self.hits(text, FREE), [1, 2, 3])
        self.assertEqual(self.hits(text, "by agreement"), [1, 2, 3])

    def test_verbatim_value_does_not_hide_a_contradicting_date(self):
        self.assertEqual(self.hits(f"Start date: {FREE}, so available from 1 March 2027\n", FREE), [1])

    def test_past_dates_are_history(self):
        self.assertEqual(self.hits("I started at Oneflow in January 2017 and joined the platform team in May 2019.\n", FREE), [])

    def test_matching_concrete_date_passes(self):
        v = "early January 2027"
        self.assertEqual(self.hits("Start date: early January 2027\nAvailable from 1 March 2027\n", v), [2])

    def test_dict_value(self):
        self.assertEqual(self.hits("Start date: by agreement\n", {"text": "by agreement"}), [])

    def test_cli(self):
        sa = tmp_json({"start_date": "by agreement"})
        ok = tempfile.NamedTemporaryFile("w", suffix=".md", delete=False)
        ok.write(f"Start date: by agreement\n{FREE}\n")
        ok.close()
        bad = tempfile.NamedTemporaryFile("w", suffix=".md", delete=False)
        bad.write("Start date: early January 2027\n")
        bad.close()
        run = lambda f: subprocess.run([sys.executable, os.path.join(PKG, "pack_check.py"), "--standing", sa, f],
                                       capture_output=True, text=True)
        self.assertEqual(run(ok.name).returncode, 0)
        r = run(bad.name)
        self.assertEqual(r.returncode, 1)
        self.assertIn("start_date", r.stdout)


class Standing(unittest.TestCase):
    def test_free_text_and_by_agreement_load(self):
        for v in (FREE, "by agreement"):
            self.assertEqual(standing.load(tmp_json({"start_date": v}))["start_date"], v)

    def test_env_path(self):
        p = tmp_json({"start_date": "by agreement"})
        old = os.environ.get("STANDING_ANSWERS")
        os.environ["STANDING_ANSWERS"] = p
        try:
            self.assertEqual(standing.load()["start_date"], "by agreement")
        finally:
            if old is None:
                os.environ.pop("STANDING_ANSWERS")
            else:
                os.environ["STANDING_ANSWERS"] = old

    def test_missing_and_empty(self):
        with self.assertRaisesRegex(standing.StandingError, "not found"):
            standing.load(os.path.join(tempfile.mkdtemp(), "nope.json"))
        with self.assertRaisesRegex(standing.StandingError, "empty"):
            standing.load(tmp_json({"start_date": " "}))


class Publish(unittest.TestCase):
    def setUp(self):
        self.src = tempfile.mkdtemp()
        self.dest = tempfile.mkdtemp()
        day = os.path.join(self.src, "2030-01-01-daily")
        os.makedirs(os.path.join(day, "acme-engineer"))
        os.makedirs(os.path.join(day, "work", "raw"))
        self.write(day, "INDEX.md", "| 1 | Acme | acme-frontend-" + "desktop-engineer/ |\n")
        self.write(day, "acme-engineer/PACK.md", (
            f"# Acme\nName: {NAME} Example\nEmail: {EMAIL}\nPhone: {PHONE}\n"
            f"- Date of birth (only if asked): {DOB}\nCV: {BOX}/ops/apply-packs/x/{NAME}-CV.pdf\n"
            "Home: /Users/" + "someone/dev\nProfile: https://www.linkedin.com/in/" + "someone-123/\n"
            "Read https://www.di.se/nyheter/ny-sven" + "s" + "k-ai-startup-ska-hitta-nya-kunder/\n"
        ))
        self.write(day, "acme-engineer/CV.pdf", "%PDF fake")
        self.write(day, "acme-engineer/answers.local.md", "local only\n")
        self.write(day, "work/notes.md", "scratch\n")
        self.write(day, "work/raw/page.md", "raw scrape\n")
        self.day = day

    def write(self, base, rel, body):
        p = os.path.join(base, rel)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "w", encoding="utf-8") as f:
            f.write(body)

    def run_pub(self, *extra):
        return subprocess.run([sys.executable, os.path.join(PKG, "publish.py"), "--src-root", self.src,
                               "--dest", self.dest, *extra, "2030-01-01-daily"], capture_output=True, text=True)

    def files(self):
        return sorted(os.path.relpath(os.path.join(d, n), self.dest) for d, _, ns in os.walk(self.dest) for n in ns)

    def test_copies_only_pack_markdown_redacted(self):
        r = self.run_pub()
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual(self.files(), ["2030-01-01-daily/INDEX.md", "2030-01-01-daily/acme-engineer/PACK.md"])
        text = open(os.path.join(self.dest, "2030-01-01-daily/acme-engineer/PACK.md")).read()
        for leak in (NAME, EMAIL, PHONE, DOB, BOX, "/Users/", "linkedin.com/in/"):
            self.assertNotIn(leak, text)
        for mark in ("[name]", "[email]", "[phone]", "[private]", "<box>", "~/dev", "[profile-url]"):
            self.assertIn(mark, text)
        # Redacted output passes the repo privacy and host-alias scans.
        self.assertEqual(pub.residual_hits("x.md", text, []), [])

    def test_standing_literals_and_deny_hosts_redacted(self):
        local = "07" + "0-111 22 33"
        sa = tmp_json({"start_date": "by agreement", "phone": {"national": local}})
        deny = tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False)
        deny.write("# hosts\nbox" + "host42\n")
        deny.close()
        self.write(self.day, "acme-engineer/PACK.md", f"Call {local} from box" + "host42\n")
        r = self.run_pub("--standing", sa, "--deny", deny.name)
        self.assertEqual(r.returncode, 0, r.stdout)
        text = open(os.path.join(self.dest, "2030-01-01-daily/acme-engineer/PACK.md")).read()
        self.assertNotIn(local, text)
        self.assertNotIn("host42", text)
        self.assertIn("[contact]", text)
        self.assertIn("[host]", text)

    def test_secret_blocks_file_and_never_prints_it(self):
        self.write(self.day, "acme-engineer/PACK.md", f"token = '{TOKEN}'\n")
        r = self.run_pub()
        self.assertEqual(r.returncode, 1)
        self.assertIn("secret", r.stdout)
        self.assertNotIn(TOKEN, r.stdout)
        self.assertFalse(os.path.exists(os.path.join(self.dest, "2030-01-01-daily/acme-engineer/PACK.md")))

    def test_gate_false_positives_marked_only_when_clean(self):
        text = pub.mark_gate_false_positives("| Acme | acme-frontend-" + "desktop-engineer/ |\nplain line\n")
        self.assertIn("pre-push-allow", text.splitlines()[0])
        self.assertTrue(text.splitlines()[0].endswith("|"))
        self.assertNotIn("pre-push-allow", text.splitlines()[1])
        self.assertNotIn("pre-push-allow", pub.mark_gate_false_positives(f"frontend-" f"desktop {TOKEN}"))


class LocalFileScan(unittest.TestCase):
    def test_privacy_scan_flags_standing_file_by_name(self):
        root = tempfile.mkdtemp()
        os.makedirs(os.path.join(root, "local"))
        with open(os.path.join(root, "local", "standing-answers.local.json"), "w") as f:
            f.write('{"start_date": "by agreement"}\n')
        r = subprocess.run([sys.executable, os.path.join(SCRIPTS, "privacy-scan.py"), "--root", root,
                            "--allow", os.devnull, "local/standing-answers.local.json"], capture_output=True, text=True)
        self.assertEqual(r.returncode, 1, r.stdout)
        self.assertIn("local-file", r.stdout)


if __name__ == "__main__":
    unittest.main()
