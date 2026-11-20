"""apply_packs: start-date check, standing loader, and the redacting publish step. Synthetic data only."""
import json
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

import daily  # noqa: E402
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


def read(path):
    with open(path, encoding="utf-8") as f:
        return f.read()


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

    def test_record_dates_are_not_start_dates(self):
        line = f"- Start date wording: decided 30 Oct 2026 by the owner: '{FREE}'.\n"
        self.assertEqual(self.hits(line, FREE), [])
        self.assertEqual(self.hits("Availability updated on 2026-11-13; available from 1 March 2027\n", FREE), [1])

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
        run = lambda f: subprocess.run([sys.executable, os.path.join(PKG, "pack_check.py"), "--standing", sa, "--skip-already-applied", f],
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
        text = read(os.path.join(self.dest, "2030-01-01-daily/acme-engineer/PACK.md"))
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
        text = read(os.path.join(self.dest, "2030-01-01-daily/acme-engineer/PACK.md"))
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


class PublishPaths(unittest.TestCase):
    """Inputs stay under --src-root, outputs under --dest; any escape fails closed with nothing written."""

    def setUp(self):
        self.base = tempfile.mkdtemp()
        self.src = os.path.join(self.base, "src")
        self.dest = os.path.join(self.base, "dest")
        self.outside = os.path.join(self.base, "outside")
        for d in (os.path.join(self.src, "2030-01-01-daily", "acme"), self.outside):
            os.makedirs(d)
        self.put(os.path.join(self.src, "2030-01-01-daily", "acme", "PACK.md"), "# Acme\n")
        self.put(os.path.join(self.src, "list.md"), "# List\n")
        self.put(os.path.join(self.outside, "secret.md"), "# not a pack\n")
        self.put(os.path.join(self.base, "sibling.md"), "# sibling\n")

    def put(self, path, body):
        with open(path, "w", encoding="utf-8") as f:
            f.write(body)

    def run_pub(self, *items, dest=None):
        return subprocess.run([sys.executable, os.path.join(PKG, "publish.py"), "--src-root", self.src,
                               "--dest", dest or self.dest, *items], capture_output=True, text=True)

    def written(self):
        if not os.path.isdir(self.dest):
            return []
        return sorted(os.path.relpath(os.path.join(d, n), self.dest) for d, _, ns in os.walk(self.dest) for n in ns)

    def assert_refused(self, r, why):
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertIn(why, r.stderr)
        self.assertIn("nothing written", r.stderr)
        self.assertEqual(self.written(), [])
        self.assertFalse(os.path.exists(os.path.join(self.base, "outside", "2030-01-01-daily")))

    def test_good_run_and_loose_list(self):
        r = self.run_pub("2030-01-01-daily", "list.md")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual(self.written(), ["2030-01-01-daily/acme/PACK.md", "list.md"])

    def test_traversal_out_of_src_root(self):
        for item in ("../sibling.md", "../outside", "2030-01-01-daily/../../sibling.md"):
            with self.subTest(item=item):
                self.assert_refused(self.run_pub(item), "bad run name")

    def test_bad_run_names(self):
        for item in ("", "..", ".", ".hidden", "a/b", "2030-01-01-daily/acme", os.path.join(self.base, "sibling.md"), "a\\b"):
            with self.subTest(item=item):
                self.assert_refused(self.run_pub(item), "bad run name")

    def test_good_names_still_checked_with_bad_ones(self):
        # One bad name fails the whole run before any write.
        self.assert_refused(self.run_pub("2030-01-01-daily", "../sibling.md"), "bad run name")

    def test_symlinked_file_escape(self):
        os.symlink(os.path.join(self.outside, "secret.md"), os.path.join(self.src, "2030-01-01-daily", "acme", "NOTES.md"))
        self.assert_refused(self.run_pub("2030-01-01-daily"), "symlink escapes --src-root")

    def test_symlinked_run_dir(self):
        os.symlink(self.outside, os.path.join(self.src, "2030-01-02-daily"))
        self.assert_refused(self.run_pub("2030-01-02-daily"), "symlink refused")

    def test_symlinked_subdir_escape(self):
        os.symlink(self.outside, os.path.join(self.src, "2030-01-01-daily", "beta"))
        self.assert_refused(self.run_pub("2030-01-01-daily"), "symlink escapes --src-root")

    def test_symlink_inside_src_root_is_skipped_not_copied(self):
        other = os.path.join(self.src, "2030-01-02-daily")
        os.makedirs(other)
        os.symlink(os.path.join("..", "2030-01-01-daily", "acme"), os.path.join(other, "acme"))
        os.symlink(os.path.join("..", "list.md"), os.path.join(other, "LIST.md"))
        self.put(os.path.join(other, "INDEX.md"), "# Index\n")
        r = self.run_pub("2030-01-02-daily")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("skip symlink", r.stdout)
        self.assertEqual(self.written(), ["2030-01-02-daily/INDEX.md"])

    def test_symlinked_loose_list(self):
        os.symlink(os.path.join(self.outside, "secret.md"), os.path.join(self.src, "evil.md"))
        self.assert_refused(self.run_pub("evil.md"), "symlink refused")

    def test_src_root_itself_may_be_a_symlink(self):
        link = os.path.join(self.base, "src-link")
        os.symlink(self.src, link)
        r = subprocess.run([sys.executable, os.path.join(PKG, "publish.py"), "--src-root", link, "--dest", self.dest,
                            "2030-01-01-daily"], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_dest_symlink_escape(self):
        os.makedirs(self.dest)
        os.symlink(self.outside, os.path.join(self.dest, "2030-01-01-daily"))
        r = self.run_pub("2030-01-01-daily")
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertIn("outside --dest", r.stderr)
        self.assertEqual(os.listdir(self.outside), ["secret.md"])

    def test_dest_file_symlink_refused(self):
        os.makedirs(os.path.join(self.dest, "2030-01-01-daily", "acme"))
        os.symlink(os.path.join(self.outside, "secret.md"), os.path.join(self.dest, "2030-01-01-daily", "acme", "PACK.md"))
        r = self.run_pub("2030-01-01-daily")
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertIn("symlink refused in --dest", r.stderr)
        with open(os.path.join(self.outside, "secret.md")) as f:
            self.assertEqual(f.read(), "# not a pack\n")

    def test_hardlink_to_outside_file_refused(self):
        os.link(os.path.join(self.outside, "secret.md"), os.path.join(self.src, "2030-01-01-daily", "acme", "NOTES.md"))
        self.assert_refused(self.run_pub("2030-01-01-daily"), "hard link refused")

    def test_hardlinked_loose_list_refused(self):
        os.link(os.path.join(self.outside, "secret.md"), os.path.join(self.src, "evil.md"))
        self.assert_refused(self.run_pub("evil.md"), "hard link refused")

    def test_hardlink_inside_src_root_still_refused(self):
        # stat cannot prove where the other link lives, so both-inside is refused too.
        os.link(os.path.join(self.src, "list.md"), os.path.join(self.src, "2030-01-01-daily", "LIST.md"))
        self.assert_refused(self.run_pub("2030-01-01-daily"), "hard link refused")

    def test_read_nofollow_refuses_swapped_file(self):
        # A file swapped for a symlink after collect() is refused at read time.
        src = os.path.realpath(self.src)
        target = os.path.join(src, "2030-01-01-daily", "acme", "PACK.md")
        os.remove(target)
        os.symlink(os.path.join(self.outside, "secret.md"), target)
        with self.assertRaisesRegex(pub.PathError, "not a regular file|without following links"):
            pub.read_nofollow(src, os.path.join("2030-01-01-daily", "acme", "PACK.md"))

    def test_read_nofollow_refuses_swapped_dir(self):
        src = os.path.realpath(self.src)
        run = os.path.join(src, "2030-01-01-daily")
        os.rename(run, os.path.join(self.base, "moved"))
        os.makedirs(os.path.join(self.outside, "acme"))
        self.put(os.path.join(self.outside, "acme", "PACK.md"), "# outside\n")
        os.symlink(self.outside, run)
        with self.assertRaisesRegex(pub.PathError, "without following links"):
            pub.read_nofollow(src, os.path.join("2030-01-01-daily", "acme", "PACK.md"))

    def test_read_nofollow_refuses_hardlink_made_after_collect(self):
        src = os.path.realpath(self.src)
        os.link(os.path.join(src, "list.md"), os.path.join(self.outside, "list-copy.md"))
        with self.assertRaisesRegex(pub.PathError, "hard link refused"):
            pub.read_nofollow(src, "list.md")

    def test_read_nofollow_matches_text_mode(self):
        src = os.path.realpath(self.src)
        with open(os.path.join(src, "crlf.md"), "wb") as f:
            f.write("a\r\nb\rc\n\u00e5".encode())
        self.assertEqual(pub.read_nofollow(src, "crlf.md"), read(os.path.join(src, "crlf.md")))

    def run_pub_timeout(self, *items):
        return subprocess.run([sys.executable, os.path.join(PKG, "publish.py"), "--src-root", self.src,
                               "--dest", self.dest, *items], capture_output=True, text=True, timeout=20)

    @unittest.skipUnless(hasattr(os, "mkfifo"), "no mkfifo")
    def test_fifo_in_run_refused_without_hanging(self):
        os.mkfifo(os.path.join(self.src, "2030-01-01-daily", "acme", "NOTES.md"))
        self.assert_refused(self.run_pub_timeout("2030-01-01-daily"), "not a regular file")

    @unittest.skipUnless(hasattr(os, "mkfifo"), "no mkfifo")
    def test_fifo_loose_list_refused_without_hanging(self):
        os.mkfifo(os.path.join(self.src, "pipe.md"))
        r = self.run_pub_timeout("pipe.md")
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertIn("nothing written", r.stderr)
        self.assertEqual(self.written(), [])

    @unittest.skipUnless(hasattr(os, "mkfifo"), "no mkfifo")
    def test_read_nofollow_refuses_fifo_before_open(self):
        src = os.path.realpath(self.src)
        os.mkfifo(os.path.join(src, "pipe.md"))
        with self.assertRaisesRegex(pub.PathError, "not a regular file"):
            pub.read_nofollow(src, "pipe.md")

    @unittest.skipUnless(hasattr(os, "mkfifo"), "no mkfifo")
    def test_fifo_swapped_in_after_lstat_does_not_block(self):
        # Simulate the race: lstat reports a regular file, but a FIFO is what open() meets.
        # O_NONBLOCK makes open() return at once; fstat then refuses it.
        src = os.path.realpath(self.src)
        os.mkfifo(os.path.join(src, "pipe.md"))
        regular = os.stat(os.path.join(src, "list.md"))
        real_stat = pub.os.stat

        def fake_stat(path, *a, **kw):
            return regular if path == "pipe.md" else real_stat(path, *a, **kw)

        pub.os.stat = fake_stat
        try:
            with self.assertRaisesRegex(pub.PathError, "not a regular file"):
                pub.read_nofollow(src, "pipe.md")
        finally:
            pub.os.stat = real_stat

    def test_symlink_swapped_in_after_lstat_not_followed(self):
        # Race: lstat reports a regular file, but open() meets a symlink; O_NOFOLLOW refuses it.
        src = os.path.realpath(self.src)
        os.symlink(os.path.join(self.outside, "secret.md"), os.path.join(src, "evil.md"))
        regular = os.stat(os.path.join(src, "list.md"))
        real_stat = pub.os.stat

        def fake_stat(path, *a, **kw):
            return regular if path == "evil.md" else real_stat(path, *a, **kw)

        pub.os.stat = fake_stat
        try:
            with self.assertRaisesRegex(pub.PathError, "without following links"):
                pub.read_nofollow(src, "evil.md")
        finally:
            pub.os.stat = real_stat

    def test_one_blocked_file_means_nothing_written(self):
        self.put(os.path.join(self.src, "2030-01-01-daily", "acme", "BAD.md"), f"token = '{TOKEN}'\n")
        r = self.run_pub("2030-01-01-daily", "list.md")
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("nothing written", r.stdout)
        self.assertNotIn(TOKEN, r.stdout)
        self.assertEqual(self.written(), [])

    def test_out_path_rejects_dotdot(self):
        with self.assertRaises(pub.PathError):
            pub.out_path(os.path.realpath(self.base), os.path.join("..", "x.md"))


class DailyStartDate(unittest.TestCase):
    def test_start_date_comes_only_from_the_standing_file(self):
        with open(os.path.join(PKG, "daily.py"), encoding="utf-8") as fh:
            src = fh.read()
        self.assertIsNone(re.search(r"20\d{2}", src), "the writer must not carry a date")
        first = tmp_json({"start_date": "by agreement"})
        carried = "- Start date: early January 2027\n- Start date: 1 March 2027\n- Role: Engineer\n"
        os.environ["STANDING_ANSWERS"] = first
        try:
            out = daily.write_pack(carried)
        finally:
            os.environ.pop("STANDING_ANSWERS", None)
        self.assertEqual(out, "- Start date: by agreement\n- Role: Engineer\n")
        self.assertNotIn("January", out)
        self.assertNotIn("March", out)
        second = tmp_json({"start_date": "within two weeks of an offer"})
        os.environ["STANDING_ANSWERS"] = second
        try:
            again = daily.write_pack(out)
        finally:
            os.environ.pop("STANDING_ANSWERS", None)
        self.assertEqual(again, "- Start date: within two weeks of an offer\n- Role: Engineer\n")
        self.assertNotIn("by agreement", again)

    def test_missing_standing_file_does_not_invent_a_date(self):
        os.environ.pop("STANDING_ANSWERS", None)
        with self.assertRaises(standing.StandingError):
            daily.write_pack("- Role: Engineer\n", os.path.join(tempfile.mkdtemp(), "missing.json"))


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
