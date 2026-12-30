"""already_applied.py: block a pack on company+role or posting_id. Synthetic data only."""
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

import already_applied as aa  # noqa: E402
import pack_check as pc  # noqa: E402

SCRIPT = os.path.join(PKG, "already_applied.py")
PACK_CHECK = os.path.join(PKG, "pack_check.py")

TRACKER = """# Applications tracker (synthetic)

| Company | Role | Apply URL | Status | Submitted at |
|---|---|---|---|---|
| Acme | Staff Engineer | https://jobs.ashbyhq.com/acme/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/application | Submitted | 2026-01-02 |
| Acme | Staff Engineer | https://jobs.ashbyhq.com/acme/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa | Rejected | 2026-02-01 |
| Beta | Product Engineer | https://job-boards.greenhouse.io/beta/jobs/44556677 | Ready to submit | - |
| Gamma | Platform Engineer | https://jobs.example.test/gamma/3 | Prepared | - |
"""

LEDGER = "\n".join([
    json.dumps({
        "company": "Acme",
        "role": "Staff Engineer",
        "link": "https://jobs.ashbyhq.com/acme/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
        "status": "submitted",
        "submit_time": "2026-01-02T12:00:00+01:00",
        "cv_version": "v1",
    }),
    json.dumps({
        "company": "Delta",
        "role": "Forward Deployed Engineer",
        "link": "https://jobs.ashbyhq.com/delta/bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb/application?src=board",
        "status": "rejected",
        "submit_time": "2026-03-01T12:00:00+01:00",
        "cv_version": "v1",
    }),
    json.dumps({
        "company": "Epsilon",
        "role": "Engineer",
        "link": "https://jobs.example.test/epsilon/9",
        "status": "prepared",
        "submit_time": None,
        "cv_version": "v1",
    }),
]) + "\n"

NEW_PACK = """# Zeta - Backend Engineer
Posting: https://career.zeta.example.test/jobs/8611111-backend-engineer
Apply: https://career.zeta.example.test/jobs/8611111-backend-engineer/applications/new
- Start date: by agreement
"""

DUP_ROLE = """# Acme - Staff Engineer
Posting: https://jobs.ashbyhq.com/acme/ffffffff-ffff-ffff-ffff-ffffffffffff
Apply: https://jobs.ashbyhq.com/acme/ffffffff-ffff-ffff-ffff-ffffffffffff/application
- Start date: by agreement
"""

DUP_ID = """# Other Co - Other Role
Posting: https://jobs.ashbyhq.com/acme/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa
Apply: https://jobs.ashbyhq.com/acme/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/application
- Start date: by agreement
"""

READY_ONLY = """# Beta - Product Engineer
Posting: https://job-boards.greenhouse.io/beta/jobs/44556677
- Start date: by agreement
"""


def write(dirpath, rel, body):
    path = os.path.join(dirpath, rel)
    os.makedirs(os.path.dirname(path) or dirpath, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(body)
    return path


class Helpers(unittest.TestCase):
    def test_link_key_strips_application_slash_and_query(self):
        url = "https://jobs.ashbyhq.com/acme/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/application?x=1#top"
        self.assertEqual(
            aa.link_key(url),
            "https://jobs.ashbyhq.com/acme/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
        )
        self.assertEqual(aa.posting_id(url), "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa")

    def test_link_key_keeps_job_query_and_drops_tracking(self):
        kept = aa.link_key(
            "https://careers.toast.example.test/jobs?utm_source=board&gh_jid=111&gh_src=list"
        )
        self.assertEqual(kept, "https://careers.toast.example.test/jobs?gh_jid=111")
        other = aa.link_key("https://careers.toast.example.test/jobs?gh_jid=222")
        self.assertNotEqual(kept, other)
        self.assertEqual(aa.posting_id(kept), "111")
        self.assertEqual(
            aa.link_key("https://careers.toast.example.test/jobs?job_id=9&gh_jid=111"),
            "https://careers.toast.example.test/jobs?gh_jid=111&job_id=9",
        )

    def test_posting_id_from_jobs_number(self):
        self.assertEqual(
            aa.posting_id("https://career.zeta.example.test/jobs/8611111-backend-engineer"),
            "8611111",
        )

    def test_open_vs_applied_status(self):
        self.assertFalse(aa.is_applied_status("Ready to submit", ledger=False))
        self.assertFalse(aa.is_applied_status("Queued, packed (2026-11-18 07:45 CET)", ledger=False))
        self.assertFalse(aa.is_applied_status("prepared", ledger=True))
        self.assertTrue(aa.is_applied_status("Submitted", ledger=False))
        self.assertTrue(aa.is_applied_status("Rejected 2026-11-13 10:03 Stockholm", ledger=False))
        self.assertTrue(aa.is_applied_status("interview", ledger=True))
        self.assertTrue(aa.is_applied_status("unknown-token", ledger=True))
        self.assertFalse(aa.is_applied_status("unknown-token", ledger=False))


class Gate(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()
        self.tracker = write(self.d, "TRACKER.md", TRACKER)
        self.ledger = write(self.d, "ledger.jsonl", LEDGER)

    def run_script(self, pack_body, name="PACK.md", extra=None):
        pack = write(self.d, name, pack_body)
        cmd = [sys.executable, SCRIPT, "--tracker", self.tracker, "--ledger", self.ledger, pack]
        if extra:
            cmd = extra + [pack] if extra[0] != sys.executable else extra
        return subprocess.run(
            [sys.executable, SCRIPT, "--tracker", self.tracker, "--ledger", self.ledger, pack],
            capture_output=True, text=True,
        ), pack

    def test_new_role_passes(self):
        r, pack = self.run_script(NEW_PACK)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual(r.stdout.strip(), "")

    def test_same_company_role_blocked(self):
        r, pack = self.run_script(DUP_ROLE)
        self.assertEqual(r.returncode, 1, r.stdout)
        self.assertIn("already applied (company+role", r.stdout)
        self.assertIn(pack, r.stdout)

    def test_same_posting_id_blocked_even_if_role_differs(self):
        r, pack = self.run_script(DUP_ID)
        self.assertEqual(r.returncode, 1, r.stdout)
        self.assertIn("already applied (posting_id", r.stdout)

    def test_ready_to_submit_does_not_block(self):
        r, pack = self.run_script(READY_ONLY)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_ledger_rejected_blocks_by_id(self):
        pack_body = """# Other - Role
Posting: https://jobs.ashbyhq.com/delta/bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb
"""
        r, pack = self.run_script(pack_body)
        self.assertEqual(r.returncode, 1, r.stdout)
        self.assertIn("posting_id", r.stdout)
        self.assertIn("ledger", r.stdout)

    def test_prepared_ledger_row_does_not_block(self):
        pack_body = """# Epsilon - Engineer
Posting: https://jobs.example.test/epsilon/9
"""
        r, pack = self.run_script(pack_body)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_missing_sources_exits_nonzero(self):
        pack = write(self.d, "empty/PACK.md", NEW_PACK)
        r = subprocess.run(
            [sys.executable, SCRIPT, "--tracker", os.path.join(self.d, "missing.md"), pack],
            capture_output=True, text=True,
        )
        self.assertEqual(r.returncode, 1)
        self.assertTrue(
            "tracker not found" in r.stderr or "no TRACKER.md or ledger" in r.stderr,
            r.stderr,
        )

    def test_tracker_without_ledger_exits_nonzero(self):
        # A ledger-only duplicate must not pass just because TRACKER.md is present
        # and KANITHANJ_LEDGER is unset.
        pack = write(self.d, "ledger-only/PACK.md", """# Delta - Forward Deployed Engineer
Posting: https://jobs.ashbyhq.com/delta/bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb
""")
        env = os.environ.copy()
        env.pop("KANITHANJ_LEDGER", None)
        env.pop("KANITHANJ_TRACKER", None)
        r = subprocess.run(
            [sys.executable, SCRIPT, "--tracker", self.tracker, pack],
            capture_output=True, text=True, env=env,
        )
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("ledger not found", r.stderr)
        self.assertNotIn("already applied", r.stdout)

    def test_output_has_no_email_or_phone_shape(self):
        r, pack = self.run_script(DUP_ROLE)
        self.assertNotRegex(r.stdout + r.stderr, r"[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}")
        self.assertNotRegex(r.stdout + r.stderr, r"\+\d{6,}")


class PackCheckFirst(unittest.TestCase):
    def test_pack_check_runs_already_applied_first(self):
        d = tempfile.mkdtemp()
        tracker = write(d, "TRACKER.md", TRACKER)
        ledger = write(d, "ledger.jsonl", LEDGER)
        pack = write(d, "PACK.md", DUP_ROLE)
        standing = write(d, "standing.json", json.dumps({"start_date": "by agreement"}))
        r = subprocess.run(
            [sys.executable, PACK_CHECK, "--standing", standing,
             "--tracker", tracker, "--ledger", ledger, pack],
            capture_output=True, text=True,
        )
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("already applied", r.stdout)
        self.assertNotIn("start_date", r.stdout)

    def test_pack_check_new_pack_still_checks_start_date(self):
        d = tempfile.mkdtemp()
        tracker = write(d, "TRACKER.md", TRACKER)
        pack = write(d, "PACK.md", NEW_PACK.replace("by agreement", "early January 2027"))
        standing = write(d, "standing.json", json.dumps({"start_date": "by agreement"}))
        ledger = write(d, "ledger.jsonl", LEDGER)
        r = subprocess.run(
            [sys.executable, PACK_CHECK, "--standing", standing,
             "--tracker", tracker, "--ledger", ledger, pack],
            capture_output=True, text=True,
        )
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("start_date", r.stdout)
        self.assertNotIn("already applied", r.stdout)


if __name__ == "__main__":
    unittest.main()
