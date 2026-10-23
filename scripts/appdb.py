#!/usr/bin/env python3
"""Local app DB for the live lab (KSP-55 live). Python 3 stdlib only. Box or laptop paths only; nothing here is committed.

  appdb.py import --db APP.db [--legacy OLD.db] [--ledger ledger.json] [--watchlist WATCHLIST.json]
      One-time, read-only import of past applications, rejections, seen postings and companies.
      The old collab-finder DB is opened with mode=ro and never written. Idempotent: a re-run adds nothing.
      Prints counts as JSON.
  appdb.py export --db APP.db
      Prints {"past": [...], "seen": n, "companies": n} for the lab bridge (past = applied or rejected).
"""
import argparse, json, os, sqlite3, sys
from urllib.parse import urlsplit, parse_qs

JOB_KEYS = ("gh_jid", "ashby_jid", "jid", "jobId", "job_id", "jobid", "career_job_req_id", "requisitionId", "reqId")
RANK = {"applied": 1, "rejected": 2}


def canon(u):
    """Same rule as canonUrl in surfaces/lab/src/live/packs.ts."""
    if not u or "://" not in u:
        return None
    x = urlsplit(u.strip())
    q = parse_qs(x.query)
    keep = "&".join(f"{k}={q[k][0]}" for k in JOB_KEYS if k in q)
    return f"https://{x.netloc.lower()}{x.path.rstrip('/')}" + (f"?{keep}" if keep else "")


def norm(s):
    return "".join(c for c in (s or "").lower() if c.isalnum())


def key(url, firm, title):
    return canon(url) or f"ft:{norm(firm)}|{norm(title)}"


SCHEMA = """
CREATE TABLE IF NOT EXISTS applications (key TEXT PRIMARY KEY, url TEXT, firm TEXT, title TEXT, kind TEXT NOT NULL,
  applied_at TEXT, source TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS seen (key TEXT PRIMARY KEY, url TEXT, firm TEXT, title TEXT, source TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS companies (key TEXT PRIMARY KEY, name TEXT NOT NULL, source TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS imports (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL DEFAULT (datetime('now')),
  counts TEXT NOT NULL);
"""


class Db:
    def __init__(self, path):
        self.c = sqlite3.connect(path)
        self.c.executescript(SCHEMA)
        self.n = {t: {"added": 0, "updated": 0, "read": 0} for t in ("applications", "seen", "companies")}

    def app(self, url, firm, title, kind, at, src):
        if kind not in RANK:
            return
        self.n["applications"]["read"] += 1
        k = key(url, firm, title)
        row = self.c.execute("SELECT kind FROM applications WHERE key=?", (k,)).fetchone()
        if row is None:
            self.c.execute("INSERT INTO applications VALUES (?,?,?,?,?,?,?)", (k, url, firm, title, kind, at, src))
            self.n["applications"]["added"] += 1
        elif RANK[kind] > RANK.get(row[0], 0):
            self.c.execute("UPDATE applications SET kind=? WHERE key=?", (kind, k))
            self.n["applications"]["updated"] += 1
        self.company(firm, src)

    def seen(self, url, firm, title, src):
        k = canon(url)
        if not k:
            return
        self.n["seen"]["read"] += 1
        cur = self.c.execute("INSERT OR IGNORE INTO seen VALUES (?,?,?,?,?)", (k, url, firm, title, src))
        self.n["seen"]["added"] += cur.rowcount
        self.company(firm, src)

    def company(self, name, src):
        if not norm(name):
            return
        self.n["companies"]["read"] += 1
        cur = self.c.execute("INSERT OR IGNORE INTO companies VALUES (?,?,?)", (norm(name), name.strip(), src))
        self.n["companies"]["added"] += cur.rowcount


def legacy(db, path):
    """Returns {opportunity id: source_url} so WATCHLIST rows (opp_id) resolve to the same key."""
    old = sqlite3.connect(f"file:{os.path.abspath(path)}?mode=ro", uri=True)
    rows = old.execute("SELECT id, source_url, company, title, status, outcome_status, applied_at FROM opportunities").fetchall()
    old.close()
    for _id, url, firm, title, status, outcome, at in rows:
        db.seen(url, firm, title, "collab-finder.db")
        if outcome == "rejected" and (status == "applied" or at):
            db.app(url, firm, title, "rejected", at, "collab-finder.db")
        elif status == "applied" or (at and outcome == "waiting"):
            db.app(url, firm, title, "applied", at, "collab-finder.db")
        else:
            db.company(firm, "collab-finder.db")
    return {r[0]: r[1] for r in rows}


def ledger(db, path):
    for r in json.load(open(path)):
        kind = "rejected" if r.get("status") == "rejected" else "applied" if r.get("submitted_at") else None
        db.seen(r.get("url"), r.get("company"), r.get("title"), "ledger.json")
        db.app(r.get("url"), r.get("company"), r.get("title"), kind, r.get("submitted_at"), "ledger.json")


def watchlist(db, path, opp_urls):
    for r in json.load(open(path)).get("rows", []):
        url = r.get("apply_url") or opp_urls.get(r.get("opp_id"))
        kind = "rejected" if r.get("watch_status") == "rejected" else "applied" if r.get("submitted_at") or r.get("applied_at") else None
        db.app(url, r.get("company"), r.get("role"), kind, r.get("submitted_at") or r.get("applied_at"), "WATCHLIST.json")


def cmd_import(a):
    db = Db(a.db)
    with db.c:
        opp_urls = legacy(db, a.legacy) if a.legacy else {}
        if a.ledger:
            ledger(db, a.ledger)
        if a.watchlist:
            watchlist(db, a.watchlist, opp_urls)
        totals = {t: db.c.execute(f"SELECT count(*) FROM {t}").fetchone()[0] for t in db.n}
        out = {"this_run": db.n, "totals": totals}
        db.c.execute("INSERT INTO imports (counts) VALUES (?)", (json.dumps(out),))
    print(json.dumps(out))


def cmd_export(a):
    c = sqlite3.connect(f"file:{os.path.abspath(a.db)}?mode=ro", uri=True)
    past = [dict(zip(("url", "firm", "title", "kind"), r)) for r in c.execute("SELECT url, firm, title, kind FROM applications ORDER BY key")]
    seen = c.execute("SELECT count(*) FROM seen").fetchone()[0]
    comp = c.execute("SELECT count(*) FROM companies").fetchone()[0]
    print(json.dumps({"past": [{**p, "firm": p["firm"] or "", "title": p["title"] or ""} for p in past], "seen": seen, "companies": comp}))


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    s = p.add_subparsers(dest="cmd", required=True)
    i = s.add_parser("import")
    i.add_argument("--db", required=True)
    i.add_argument("--legacy")
    i.add_argument("--ledger")
    i.add_argument("--watchlist")
    e = s.add_parser("export")
    e.add_argument("--db", required=True)
    a = p.parse_args(argv)
    (cmd_import if a.cmd == "import" else cmd_export)(a)


if __name__ == "__main__":
    sys.exit(main())
