"""submit_guard.py: refuse a submit off the approved list or with a changed posting."""
import hashlib
import os
import re
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPTS = os.path.dirname(HERE)
PKG = os.path.join(SCRIPTS, "apply_packs")
sys.path.insert(0, PKG)

import submit_guard as sg  # noqa: E402

SCRIPT = os.path.join(PKG, "submit_guard.py")

PACK = """# Zeta - Backend Engineer
Posting: https://career.zeta.example.test/jobs/8611111-backend-engineer
Apply: https://career.zeta.example.test/jobs/8611111-backend-engineer/applications/new
- Start date: by agreement
"""

CHANGED_PACK = """# Zeta - Backend Engineer
Posting: https://career.zeta.example.test/jobs/9999999-backend-engineer
Apply: https://career.zeta.example.test/jobs/9999999-backend-engineer/applications/new
"""

OTHER_PACK = """# Acme - Staff Engineer
Posting: https://jobs.ashbyhq.com/acme/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa
"""


def write(dirpath, rel, body):
    path = os.path.join(dirpath, rel)
    os.makedirs(os.path.dirname(path) or dirpath, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(body)
    return path


def fp(text):
    return sg.fingerprint(text)


class ParseApproved(unittest.TestCase):
    def test_requires_date_and_paths(self):
        with self.assertRaisesRegex(ValueError, "no date"):
            sg.parse_approved("some-pack/zeta-backend\n")
        with self.assertRaisesRegex(ValueError, "no pack paths"):
            sg.parse_approved("# Batch approved 2026-11-20\n")

    def test_date_and_paths(self):
        date, entries = sg.parse_approved(
            "# Batch approved 2026-11-20\n"
            "2026-11-18-daily/zeta-backend\n"
            "# comment\n"
            "2026-11-18-daily/other 8611111 abcdef\n"
        )
        self.assertEqual(date, "2026-11-20")
        self.assertEqual(entries[0]["path"], "2026-11-18-daily/zeta-backend")
        self.assertEqual(entries[1]["posting_id"], "8611111")
        self.assertEqual(entries[1]["fingerprint"], "abcdef")

    def test_date_key_form(self):
        date, entries = sg.parse_approved("date: 2026-11-20\npacks/zeta-backend\n")
        self.assertEqual(date, "2026-11-20")
        self.assertEqual(entries[0]["path"], "packs/zeta-backend")


class Guard(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()
        self.pack_dir = os.path.join(self.d, "apply-packs", "2026-11-18-daily", "zeta-backend")
        self.pack = write(self.pack_dir, "PACK.md", PACK)
        self.live = "Zeta is hiring a Backend Engineer. The role is open.\n"

    def approved(self, body):
        return write(self.d, "BATCH-APPROVED.md", body)

    def run_guard(self, approved_body, pack=None, current=None, ledger=None):
        approved = self.approved(approved_body)
        cmd = [sys.executable, SCRIPT, "--bundle", self.d, "--pack", pack or self.pack_dir]
        if current is not None:
            cur = write(self.d, "live.txt", current)
            cmd += ["--current-posting", cur]
        if ledger is not None:
            cmd += ["--ledger", ledger]
        return subprocess.run(cmd, capture_output=True, text=True)

    def test_listed_pack_passes(self):
        r = self.run_guard("# Batch approved 2026-11-20\n2026-11-18-daily/zeta-backend\n")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual(r.stdout.strip(), "")

    def test_unlisted_pack_refused(self):
        other = write(self.d, "apply-packs/other/PACK.md", OTHER_PACK)
        r = self.run_guard("# Batch approved 2026-11-20\n2026-11-18-daily/zeta-backend\n", pack=os.path.dirname(other))
        self.assertEqual(r.returncode, 1, r.stdout)
        self.assertIn("not on BATCH-APPROVED.md", r.stdout)

    def test_posting_id_change_refused(self):
        body = (
            "# Batch approved 2026-11-20\n"
            "2026-11-18-daily/zeta-backend 8611111\n"
        )
        r = self.run_guard(body)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        write(self.pack_dir, "PACK.md", CHANGED_PACK)
        r = self.run_guard(body)
        self.assertEqual(r.returncode, 1, r.stdout)
        self.assertIn("posting changed (posting_id)", r.stdout)

    def test_fingerprint_change_refused(self):
        digest = fp(self.live)
        body = (
            f"# Batch approved 2026-11-20\n"
            f"2026-11-18-daily/zeta-backend 8611111 {digest}\n"
        )
        r = self.run_guard(body, current=self.live)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        r = self.run_guard(body, current=self.live + "\nNow closed. Role filled.\n")
        self.assertEqual(r.returncode, 1, r.stdout)
        self.assertIn("posting changed", r.stdout)

    def test_missing_file_or_date_refused(self):
        r = subprocess.run(
            [sys.executable, SCRIPT, "--bundle", self.d, "--pack", self.pack_dir],
            capture_output=True, text=True,
        )
        self.assertEqual(r.returncode, 1)
        self.assertIn("BATCH-APPROVED.md not found", r.stdout)
        self.approved("2026-11-18-daily/zeta-backend\n")
        r = subprocess.run(
            [sys.executable, SCRIPT, "--bundle", self.d, "--pack", self.pack_dir],
            capture_output=True, text=True,
        )
        self.assertEqual(r.returncode, 1)
        self.assertIn("no date", r.stdout)


    def test_same_slug_different_day_refused(self):
        other = write(
            self.d,
            "apply-packs/2026-11-20-daily/zeta-backend/PACK.md",
            PACK,
        )
        r = self.run_guard(
            "# Batch approved 2026-11-20\n2026-11-18-daily/zeta-backend\n",
            pack=os.path.dirname(other),
        )
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("not on BATCH-APPROVED.md", r.stdout)

    def test_leftover_placeholder_refused(self):
        write(self.pack_dir, "PACK.md", PACK + "\n[PLACEHOLDER]\n")
        r = self.run_guard("# Batch approved 2026-11-20\n2026-11-18-daily/zeta-backend\n")
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("leftover placeholder", r.stdout)

    def test_leftover_question_for_him_refused(self):
        write(self.pack_dir, "CLAIMS.md", "Open: [QUESTION FOR HIM]\n")
        r = self.run_guard("# Batch approved 2026-11-20\n2026-11-18-daily/zeta-backend\n")
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("leftover placeholder", r.stdout)

    def test_second_run_is_refused_after_a_crash_window(self):
        body = "# Batch approved 2026-11-20\n2026-11-18-daily/zeta-backend\n"
        r = self.run_guard(body)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        r = self.run_guard(body)
        self.assertEqual(r.returncode, 1, r.stdout)
        self.assertIn("already attempted", r.stdout)

    def test_unapproved_does_not_claim(self):
        other = write(self.d, "apply-packs/other/PACK.md", OTHER_PACK)
        r = self.run_guard(
            "# Batch approved 2026-11-20\n2026-11-18-daily/zeta-backend\n",
            pack=os.path.dirname(other),
        )
        self.assertEqual(r.returncode, 1, r.stdout)
        self.assertFalse(os.path.isdir(os.path.join(self.d, "BATCH-ATTEMPTS")))

    def test_recorded_role_is_refused_and_prepared_is_not(self):
        body = "# Batch approved 2026-11-20\n2026-11-18-daily/zeta-backend\n"
        link = "https://career.zeta.example.test/jobs/8611111-backend-engineer"
        prepared = write(
            self.d,
            "prepared.jsonl",
            '{"company":"Zeta","role":"Backend Engineer","link":"%s","status":"prepared","cv_version":"v1"}\n' % link,
        )
        r = self.run_guard(body, ledger=prepared)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        submitted = write(
            self.d,
            "submitted.jsonl",
            '{"company":"Zeta","role":"Backend Engineer","link":"%s/application","status":"submitted","cv_version":"v1"}\n'
            % link,
        )
        approved = write(self.d, "recorded-case/BATCH-APPROVED.md", body)
        r = subprocess.run(
            [
                sys.executable,
                SCRIPT,
                "--bundle",
                self.d,
                "--approved",
                approved,
                "--pack",
                self.pack_dir,
                "--ledger",
                submitted,
            ],
            capture_output=True,
            text=True,
        )
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("already recorded", r.stdout)
        self.assertFalse(os.path.isdir(os.path.join(self.d, "recorded-case", "BATCH-ATTEMPTS")))

    def test_output_has_no_email_or_phone_shape(self):
        r = self.run_guard("# Batch approved 2026-11-20\n2026-11-18-daily/other-role\n")
        self.assertNotRegex(r.stdout + r.stderr, r"[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}")
        self.assertNotRegex(r.stdout + r.stderr, r"\+\d{6,}")


class AdmitSubmit(unittest.TestCase):
    def test_crash_after_claim_blocks_the_next_submit(self):
        approved = {"r1"}
        attempted = set()
        self.assertEqual(sg.admit_submit(approved, attempted, set(), "r1"), "claim")
        attempted.add("r1")
        self.assertEqual(sg.admit_submit(approved, attempted, set(), "r1"), "attempted")
        self.assertEqual(sg.admit_submit(approved, attempted, set(), "r2"), "unapproved")
        self.assertEqual(sg.admit_submit(approved, attempted, {"r1"}, "r1"), "recorded")

    def test_unapproved_and_replay_never_claim_twice(self):
        roles = ["r1", "r2"]
        for mask in range(1 << len(roles)):
            approved = {roles[i] for i in range(len(roles)) if mask & (1 << i)}
            attempted = set()
            recorded = set()
            submits = {r: 0 for r in roles}
            records = {r: 0 for r in roles}
            phase = "idle"
            role = None
            for r in list(roles) + list(roles):
                if phase != "idle":
                    if phase == "claimed":
                        submits[role] += 1
                        phase = "submitted"
                    phase = "idle"
                decision = sg.admit_submit(approved, attempted, recorded, r)
                if decision == "claim":
                    self.assertIn(r, approved)
                    attempted.add(r)
                    phase = "claimed"
                    role = r
                else:
                    self.assertNotEqual(decision, "claim")
                if role is not None and submits[role] >= 1 and role not in recorded:
                    recorded.add(role)
                    records[role] += 1
                if role is not None and role in recorded:
                    self.assertIn(role, recorded)
            for r in roles:
                self.assertLessEqual(submits[r], 1)
                self.assertLessEqual(records[r], 1)
                if submits[r]:
                    self.assertIn(r, approved)
                self.assertNotEqual(sg.admit_submit(approved, attempted, recorded, r), "claim")


if __name__ == "__main__":
    unittest.main()
