"""submit_guard.py: refuse a submit off the approved list or with a changed posting."""
import errno
import os
import re
import stat
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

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
        if ledger is None:
            ledger = self._empty_ledger()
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

    def _empty_ledger(self, directory=None):
        return write(directory or self.d, "ledger.jsonl", "")

    def test_two_packs_for_one_posting_refuses_the_second(self):
        other_dir = os.path.join(self.d, "apply-packs", "2026-11-18-daily", "zeta-backend-copy")
        write(other_dir, "PACK.md", PACK)
        ledger = self._empty_ledger()
        body = (
            "# Batch approved 2026-11-20\n"
            "2026-11-18-daily/zeta-backend\n"
            "2026-11-18-daily/zeta-backend-copy\n"
        )
        r = self.run_guard(body, ledger=ledger)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        r = self.run_guard(body, pack=other_dir, ledger=ledger)
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("already attempted", r.stdout)

        parent = tempfile.mkdtemp()
        batch_a = os.path.join(parent, "batch-a")
        batch_b = os.path.join(parent, "batch-b")
        pack_a = os.path.join(batch_a, "apply-packs", "2026-11-18-daily", "zeta-backend")
        pack_b = os.path.join(batch_b, "apply-packs", "2026-11-19-daily", "zeta-backend")
        write(pack_a, "PACK.md", PACK)
        write(pack_b, "PACK.md", PACK)
        write(batch_a, "BATCH-APPROVED.md", "# Batch approved 2026-11-20\n2026-11-18-daily/zeta-backend\n")
        write(batch_b, "BATCH-APPROVED.md", "# Batch approved 2026-11-21\n2026-11-19-daily/zeta-backend\n")
        shared = self._empty_ledger(parent)
        r = subprocess.run(
            [sys.executable, SCRIPT, "--bundle", batch_a, "--pack", pack_a, "--ledger", shared],
            capture_output=True, text=True,
        )
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        r = subprocess.run(
            [sys.executable, SCRIPT, "--bundle", batch_b, "--pack", pack_b, "--ledger", shared],
            capture_output=True, text=True,
        )
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("already attempted", r.stdout)

    def test_missing_or_omitted_ledger_is_refused(self):
        body = "# Batch approved 2026-11-20\n2026-11-18-daily/zeta-backend\n"
        self.approved(body)
        env = os.environ.copy()
        env.pop("KANITHANJ_LEDGER", None)
        r = subprocess.run(
            [sys.executable, SCRIPT, "--bundle", self.d, "--pack", self.pack_dir],
            capture_output=True, text=True, env=env,
        )
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertRegex(r.stdout + r.stderr, r"ledger")

        env["KANITHANJ_LEDGER"] = ""
        r = subprocess.run(
            [sys.executable, SCRIPT, "--bundle", self.d, "--pack", self.pack_dir],
            capture_output=True, text=True, env=env,
        )
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertRegex(r.stdout + r.stderr, r"ledger")

        missing = os.path.join(self.d, "no-such-ledger.jsonl")
        r = subprocess.run(
            [sys.executable, SCRIPT, "--bundle", self.d, "--pack", self.pack_dir, "--ledger", missing],
            capture_output=True, text=True, env=env,
        )
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertRegex(r.stdout + r.stderr, r"ledger")

    def test_statusless_ledger_row_is_refused(self):
        body = "# Batch approved 2026-11-20\n2026-11-18-daily/zeta-backend\n"
        link = "https://career.zeta.example.test/jobs/8611111-backend-engineer"
        statusless = write(
            self.d,
            "statusless.jsonl",
            '{"company":"Zeta","role":"Backend Engineer","link":"%s","cv_version":"v1"}\n' % link,
        )
        r = self.run_guard(body, ledger=statusless)
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("already recorded", r.stdout)

        bad = write(self.d, "array-line.jsonl", '["not","an","object"]\n')
        r = self.run_guard(body, ledger=bad)
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertNotIn("AttributeError", r.stdout + r.stderr)
        self.assertRegex(r.stdout + r.stderr, r"ledger")

    def test_claim_fsyncs_attempts_directory(self):
        body = "# Batch approved 2026-11-20\n2026-11-18-daily/zeta-backend\n"
        self.approved(body)
        ledger = self._empty_ledger()
        dir_fsyncs = []
        real_fsync = os.fsync

        def counting_fsync(fd):
            try:
                if stat.S_ISDIR(os.fstat(fd).st_mode):
                    dir_fsyncs.append(fd)
            except OSError:
                pass
            return real_fsync(fd)

        with mock.patch.object(sg.os, "fsync", side_effect=counting_fsync):
            rc = sg.main(["--bundle", self.d, "--pack", self.pack_dir, "--ledger", ledger])
        self.assertEqual(rc, 0)
        self.assertGreaterEqual(len(dir_fsyncs), 1)

    def _pack(self, directory, company, url, slug):
        body = f"# {company} - Backend Engineer\nPosting: {url}\n"
        return write(directory, f"apply-packs/2026-11-18-daily/{slug}/PACK.md", body)

    def _claim_keys(self, directory):
        attempts = os.path.join(directory, "BATCH-ATTEMPTS")
        keys = set()
        if not os.path.isdir(attempts):
            return keys
        for name in os.listdir(attempts):
            path = os.path.join(attempts, name)
            if os.path.isfile(path):
                with open(path, encoding="utf-8") as f:
                    keys.add(f.read().strip())
        return keys

    def test_same_url_different_company_names_refused(self):
        url = "https://career.zeta.example.test/jobs/8611111-backend-engineer"
        first = os.path.dirname(self._pack(self.d, "Acme", url, "acme-backend"))
        second = os.path.dirname(self._pack(self.d, "Acme AB", url, "acme-ab-backend"))
        body = (
            "# Batch approved 2026-11-20\n"
            "2026-11-18-daily/acme-backend\n"
            "2026-11-18-daily/acme-ab-backend\n"
        )
        ledger = self._empty_ledger()
        r = self.run_guard(body, pack=first, ledger=ledger)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        r = self.run_guard(body, pack=second, ledger=ledger)
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("already attempted", r.stdout)

    def test_explicit_id_and_url_alias_refused(self):
        url = "https://jobs.ashbyhq.com/acme/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
        first = os.path.dirname(self._pack(self.d, "Acme", url, "acme-uuid"))
        second = os.path.dirname(
            self._pack(self.d, "Other Co", url + "/application", "other-uuid")
        )
        body = (
            "# Batch approved 2026-11-20\n"
            "2026-11-18-daily/acme-uuid\n"
            "2026-11-18-daily/other-uuid\n"
        )
        ledger = self._empty_ledger()
        r = self.run_guard(body, pack=first, ledger=ledger)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        keys = self._claim_keys(self.d)
        self.assertTrue(any(k.startswith("id|") for k in keys), keys)
        self.assertTrue(any(k.startswith("url|") for k in keys), keys)
        r = self.run_guard(body, pack=second, ledger=ledger)
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("already attempted", r.stdout)

    def test_distinct_gh_jid_values_both_pass(self):
        first = os.path.dirname(
            self._pack(
                self.d,
                "Toast",
                "https://careers.toast.example.test/jobs?gh_jid=111",
                "toast-111",
            )
        )
        second = os.path.dirname(
            self._pack(
                self.d,
                "Toast",
                "https://careers.toast.example.test/jobs?gh_jid=222",
                "toast-222",
            )
        )
        body = (
            "# Batch approved 2026-11-20\n"
            "2026-11-18-daily/toast-111\n"
            "2026-11-18-daily/toast-222\n"
        )
        ledger = self._empty_ledger()
        r = self.run_guard(body, pack=first, ledger=ledger)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        r = self.run_guard(body, pack=second, ledger=ledger)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_same_gh_jid_with_tracking_params_refused(self):
        first = os.path.dirname(
            self._pack(
                self.d,
                "Toast",
                "https://careers.toast.example.test/jobs?gh_jid=111&utm_source=board",
                "toast-track-a",
            )
        )
        second = os.path.dirname(
            self._pack(
                self.d,
                "Toast",
                "https://careers.toast.example.test/jobs?utm_campaign=x&gh_jid=111&gh_src=list",
                "toast-track-b",
            )
        )
        body = (
            "# Batch approved 2026-11-20\n"
            "2026-11-18-daily/toast-track-a\n"
            "2026-11-18-daily/toast-track-b\n"
        )
        ledger = self._empty_ledger()
        r = self.run_guard(body, pack=first, ledger=ledger)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        r = self.run_guard(body, pack=second, ledger=ledger)
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("already attempted", r.stdout)

    def _dir_sync_paths(self):
        synced = []
        real_fsync = os.fsync

        def counting_fsync(fd):
            try:
                if stat.S_ISDIR(os.fstat(fd).st_mode):
                    synced.append(os.path.realpath(os.readlink(f"/proc/self/fd/{fd}")))
            except OSError:
                pass
            return real_fsync(fd)

        return synced, counting_fsync

    def test_parent_directory_synced_on_every_claim(self):
        other = os.path.dirname(self._pack(self.d, "Acme", OTHER_PACK.split("Posting: ", 1)[1].strip(), "acme-staff"))
        body = (
            "# Batch approved 2026-11-20\n"
            "2026-11-18-daily/zeta-backend\n"
            "2026-11-18-daily/acme-staff\n"
        )
        self.approved(body)
        ledger_home = tempfile.mkdtemp()
        ledger = self._empty_ledger(ledger_home)
        batch_attempts = os.path.realpath(os.path.join(self.d, "BATCH-ATTEMPTS"))
        batch_parent = os.path.realpath(self.d)
        ledger_attempts = os.path.realpath(os.path.join(ledger_home, "BATCH-ATTEMPTS"))
        ledger_parent = os.path.realpath(ledger_home)

        synced, counting = self._dir_sync_paths()
        with mock.patch.object(sg.os, "fsync", side_effect=counting):
            rc = sg.main(["--bundle", self.d, "--pack", self.pack_dir, "--ledger", ledger])
        self.assertEqual(rc, 0)
        self.assertIn(batch_attempts, synced)
        self.assertIn(batch_parent, synced)
        self.assertIn(ledger_attempts, synced)
        self.assertIn(ledger_parent, synced)

        synced.clear()
        with mock.patch.object(sg.os, "fsync", side_effect=counting):
            rc = sg.main(["--bundle", self.d, "--pack", other, "--ledger", ledger])
        self.assertEqual(rc, 0)
        self.assertIn(batch_parent, synced)
        self.assertIn(ledger_parent, synced)

    def test_fullfsync_success_fallback_and_eio(self):
        body = "# Batch approved 2026-11-20\n2026-11-18-daily/zeta-backend\n"
        self.approved(body)
        ledger = self._empty_ledger()
        full = getattr(sg.fcntl, "F_FULLFSYNC", 51)
        fsync_calls = []
        real_fsync = os.fsync

        def counting_fsync(fd):
            fsync_calls.append(fd)
            return real_fsync(fd)

        with mock.patch.object(sg.fcntl, "F_FULLFSYNC", full, create=True):
            with mock.patch.object(sg.fcntl, "fcntl", return_value=0) as full_sync:
                with mock.patch.object(sg.os, "fsync", side_effect=counting_fsync):
                    rc = sg.main(["--bundle", self.d, "--pack", self.pack_dir, "--ledger", ledger])
        self.assertEqual(rc, 0)
        self.assertGreaterEqual(full_sync.call_count, 1)
        self.assertEqual(fsync_calls, [])

        # Fresh claim dirs for the fallback and error cases.
        for name in ("BATCH-ATTEMPTS",):
            path = os.path.join(self.d, name)
            if os.path.isdir(path):
                for entry in os.listdir(path):
                    os.remove(os.path.join(path, entry))

        def unsupported(fd, op, arg=0):
            raise OSError(errno.EINVAL, "unsupported")

        fsync_calls.clear()
        with mock.patch.object(sg.fcntl, "F_FULLFSYNC", full, create=True):
            with mock.patch.object(sg.fcntl, "fcntl", side_effect=unsupported):
                with mock.patch.object(sg.os, "fsync", side_effect=counting_fsync):
                    rc = sg.main(["--bundle", self.d, "--pack", self.pack_dir, "--ledger", ledger])
        self.assertEqual(rc, 0)
        self.assertGreaterEqual(len(fsync_calls), 1)

        for entry in os.listdir(os.path.join(self.d, "BATCH-ATTEMPTS")):
            os.remove(os.path.join(self.d, "BATCH-ATTEMPTS", entry))

        def disk_error(fd, op, arg=0):
            raise OSError(errno.EIO, "disk error")

        with mock.patch.object(sg.fcntl, "F_FULLFSYNC", full, create=True):
            with mock.patch.object(sg.fcntl, "fcntl", side_effect=disk_error):
                rc = sg.main(["--bundle", self.d, "--pack", self.pack_dir, "--ledger", ledger])
        self.assertEqual(rc, 1)

    def test_kanithanj_ledger_fallback_succeeds(self):
        body = "# Batch approved 2026-11-20\n2026-11-18-daily/zeta-backend\n"
        self.approved(body)
        ledger = self._empty_ledger()
        env = os.environ.copy()
        env["KANITHANJ_LEDGER"] = ledger
        r = subprocess.run(
            [sys.executable, SCRIPT, "--bundle", self.d, "--pack", self.pack_dir],
            capture_output=True, text=True, env=env,
        )
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)


if __name__ == "__main__":
    unittest.main()
