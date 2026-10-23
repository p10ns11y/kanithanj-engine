"""appdb.py on synthetic data only: read-only legacy open, idempotent import, rejection precedence, export."""
import json, os, sqlite3, subprocess, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import appdb  # noqa: E402


def legacy_db(path):
    c = sqlite3.connect(path)
    c.execute("CREATE TABLE opportunities (id INTEGER PRIMARY KEY, source_url TEXT, title TEXT, company TEXT, jd_text TEXT, status TEXT, outcome_status TEXT, applied_at TEXT)")
    c.executemany("INSERT INTO opportunities VALUES (?,?,?,?,'',?,?,?)", [
        (1, "https://jobs.example.test/acme/1/", "Eng", "Acme", "applied", "rejected", "2030-01-01"),
        (2, "https://jobs.example.test/beta/2?utm=x", "Dev", "Beta", "applied", "waiting", "2030-01-02"),
        (3, "https://jobs.example.test/gamma/3", "Ops", "Gamma", "new", None, None),
        (4, None, "Lead", "Delta", "prepped", "withdrawn", None),
        (5, "https://x.test/jobs/search?gh_jid=7&q=1", "SWE", "Eps", "archived", "rejected", "2030-01-03"),
    ])
    c.commit(); c.close()


class AppDb(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()
        self.old = os.path.join(self.d, "old.db"); legacy_db(self.old)
        self.ledger = os.path.join(self.d, "ledger.json")
        json.dump([{"company": "Zeta", "title": "SE", "url": "https://jobs.example.test/zeta/9", "status": "rejected", "submitted_at": "2030-01-04"},
                   {"company": "Eta", "title": "FE", "url": "https://jobs.example.test/eta/8", "submitted_at": "2030-01-05"},
                   {"company": "Theta", "title": "BE", "url": None}], open(self.ledger, "w"))
        self.watch = os.path.join(self.d, "WATCHLIST.json")
        json.dump({"rows": [{"opp_id": 2, "company": "Beta", "role": "Dev", "watch_status": "rejected", "submitted_at": "2030-01-02"},
                            {"company": "Iota", "role": "PE", "watch_status": "waiting", "applied_at": "2030-01-06"},
                            {"company": "Kappa", "role": "X", "watch_status": "waiting"}]}, open(self.watch, "w"))
        self.db = os.path.join(self.d, "app.db")

    def run_import(self):
        out = subprocess.run([sys.executable, os.path.join(os.path.dirname(HERE), "appdb.py"), "import", "--db", self.db, "--legacy", self.old,
                              "--ledger", self.ledger, "--watchlist", self.watch], capture_output=True, text=True, check=True).stdout
        return json.loads(out)

    def test_import_is_idempotent_and_counts(self):
        before = os.stat(self.old).st_mtime_ns
        a = self.run_import()
        self.assertEqual(a["totals"], {"applications": 6, "seen": 6, "companies": 8})
        self.assertEqual(a["this_run"]["applications"]["updated"], 1)
        b = self.run_import()
        self.assertEqual(b["totals"], a["totals"])
        self.assertEqual({t: b["this_run"][t]["added"] for t in b["this_run"]}, {"applications": 0, "seen": 0, "companies": 0})
        self.assertEqual(os.stat(self.old).st_mtime_ns, before)

    def test_export_kinds(self):
        self.run_import()
        out = subprocess.run([sys.executable, os.path.join(os.path.dirname(HERE), "appdb.py"), "export", "--db", self.db], capture_output=True, text=True, check=True).stdout
        e = json.loads(out)
        kinds = {p["firm"]: p["kind"] for p in e["past"]}
        self.assertEqual(kinds, {"Acme": "rejected", "Beta": "rejected", "Eps": "rejected", "Zeta": "rejected", "Eta": "applied", "Iota": "applied"})
        self.assertEqual((e["seen"], e["companies"]), (6, 8))

    def test_legacy_open_is_read_only(self):
        c = sqlite3.connect(f"file:{self.old}?mode=ro", uri=True)
        with self.assertRaises(sqlite3.OperationalError):
            c.execute("DELETE FROM opportunities")

    def test_canon_matches_lab_rule(self):
        self.assertEqual(appdb.canon(" http://Jobs.Example.TEST/a/b/?utm=1#x"), "https://jobs.example.test/a/b")
        self.assertEqual(appdb.canon("https://x.test/jobs/search?q=1&gh_jid=42"), "https://x.test/jobs/search?gh_jid=42")
        self.assertEqual(appdb.canon("https://x.test/job?career_job_req_id=123&utm_source=li&gclid=g"), "https://x.test/job?career_job_req_id=123")
        self.assertEqual(appdb.canon("https://x.test/apply?ref=feed&reqId=5&jobId=55"), "https://x.test/apply?jobId=55&reqId=5")
        self.assertIsNone(appdb.canon(None)); self.assertIsNone(appdb.canon("nope"))
        self.assertEqual(appdb.key(None, "A b", "C-d"), "ft:ab|cd")


if __name__ == "__main__":
    unittest.main()
