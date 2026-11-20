"""privacy-scan.py and host-alias-scan.py on synthetic snippets only."""
import os
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPTS = os.path.dirname(HERE)
PRIV = os.path.join(SCRIPTS, "privacy-scan.py")
HOST = os.path.join(SCRIPTS, "host-alias-scan.py")


def run(script, root, rel, body, extra=None):
    path = os.path.join(root, rel)
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(body)
    cmd = [sys.executable, script, "--root", root, rel]
    if extra:
        cmd.extend(extra)
    return subprocess.run(cmd, capture_output=True, text=True)


class PrivacyScan(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()

    def test_flags_home_path_email_and_phone(self):
        body = "see " + "/home/" + "someone and a@" + "secret.org plus +" + "46123456789\n"
        r = run(PRIV, self.d, "note.md", body, extra=["--allow", os.devnull])
        self.assertEqual(r.returncode, 1, r.stdout)
        self.assertIn("home-path", r.stdout)
        self.assertIn("email", r.stdout)
        self.assertIn("phone", r.stdout)

    def test_allows_example_email_and_runner_home(self):
        r = run(PRIV, self.d, "ok.md", "write to alex@example.com from /home/runner/work\n", extra=["--allow", os.devnull])
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertIn("hits 0", r.stdout)

    def test_flags_box_path(self):
        r = run(PRIV, self.d, "p.rs", 'let p = "' + "/work" + "space/secret\";\n", extra=["--allow", os.devnull])
        self.assertEqual(r.returncode, 1, r.stdout)
        self.assertIn("box-path", r.stdout)

    def test_flags_private_host(self):
        r = run(PRIV, self.d, "h.md", "host " + "mza" + "pan" + " is private\n", extra=["--allow", os.devnull])
        self.assertEqual(r.returncode, 1, r.stdout)
        self.assertIn("private-host", r.stdout)

    def test_ignores_npm_version_and_fictional_phone(self):
        body = "font @ibm/plex-sans@1.1.0 and call +1 555 0100\n"
        r = run(PRIV, self.d, "ok.md", body, extra=["--allow", os.devnull])
        self.assertEqual(r.returncode, 0, r.stdout)

    def test_unreadable_pdf_is_a_hit_without_printing_contents(self):
        rel = "broken.pdf"
        path = os.path.join(self.d, rel)
        with open(path, "wb") as f:
            f.write(b"%PDF-1.4\n% fictional stub, not a real PDF\n")
        r = subprocess.run(
            [sys.executable, PRIV, "--root", self.d, "--allow", os.devnull, rel],
            capture_output=True, text=True,
        )
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("unreadable-pdf", r.stdout)
        self.assertIn(rel + ":", r.stdout)
        self.assertNotIn("fictional stub", r.stdout + r.stderr)


class HostAliasScan(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()

    def test_allows_public_aliases(self):
        r = run(HOST, self.d, "ok.md", "ran on laptop-1, laptop-2 and mac-mini\n")
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertIn("hits 0", r.stdout)

    def test_flags_home_and_cgnat(self):
        body = "ssh " + "/Users/" + "someone at 100." + "64.0.2\n"
        r = run(HOST, self.d, "bad.md", body)
        self.assertEqual(r.returncode, 1, r.stdout)
        self.assertIn("home-path", r.stdout)
        self.assertIn("cgnat-ip", r.stdout)




if __name__ == "__main__":
    unittest.main()


def write_pdf(path, text):
    payload = f"BT /F1 12 Tf 10 100 Td ({text}) Tj ET".encode()
    pdf = (
        b"%PDF-1.4\n"
        b"1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n"
        b"2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n"
        b"3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 144]/Contents 4 0 R"
        b"/Resources<</Font<</F1 5 0 R>>>>>>endobj\n"
        + f"4 0 obj<</Length {len(payload)}>>stream\n".encode()
        + payload
        + b"\nendstream\nendobj\n"
        b"5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\n"
        b"trailer<</Size 6/Root 1 0 R>>\nstartxref\n0\n%%EOF\n"
    )
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    with open(path, "wb") as f:
        f.write(pdf)


class PrivacyScanPdf(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()

    def test_allowlisted_public_cv_pdf_is_ignored(self):
        rel = "data/distillation/pera" + "manathan-sathya" + "moorthy-cv.pdf"
        write_pdf(os.path.join(self.d, rel), "call +" + "46 " + "70 " + "123 " + "45 " + "67")
        allow = os.path.join(self.d, "allow")
        with open(allow, "w", encoding="utf-8") as f:
            f.write("*\tdata/distillation/pera" + "manathan-sathya" + "moorthy-cv.pdf\n")
        r = subprocess.run(
            [sys.executable, PRIV, "--root", self.d, "--allow", allow, rel],
            capture_output=True, text=True,
        )
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("hits 0", r.stdout)
        self.assertNotIn("123", r.stdout + r.stderr)
        self.assertNotIn("+" + "46", r.stdout + r.stderr)

    def test_non_allowlisted_pdf_flags_phone_without_printing_it(self):
        rel = "secret.pdf"
        write_pdf(os.path.join(self.d, rel), "call +" + "46 " + "70 " + "123 " + "45 " + "67")
        r = subprocess.run(
            [sys.executable, PRIV, "--root", self.d, "--allow", os.devnull, rel],
            capture_output=True, text=True,
        )
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("phone", r.stdout)
        self.assertNotIn("123", r.stdout + r.stderr)
        self.assertNotIn("+" + "46", r.stdout + r.stderr)
