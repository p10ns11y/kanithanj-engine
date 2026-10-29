#!/usr/bin/env python3
"""Build a kanithanj data dir from local box files (real data). Writes ONLY to --out, which must be outside
this repo. Reads: job index jobs.jsonl, apply-watch WATCHLIST.json, apply-packs TRACKER.md. No network.

Out files: postings.json (Posting rows), history.json (HistoryRow rows from verified ledger rows only),
scores.json ({"scores": {id: {"score", "kind": "index_fit_score"}}}), profile.json (hard-rule profile).
Statuses are copied, never invented: WATCHLIST watch_status rejected -> rejected, waiting/parked -> applied;
TRACKER rows whose Status column is exactly "Submitted" with a date -> applied.
"""
import argparse, hashlib, json, os, re, sys

ap = argparse.ArgumentParser()
ap.add_argument("--jobs", required=True)
ap.add_argument("--watchlist", required=True)
ap.add_argument("--tracker", required=True)
ap.add_argument("--out", required=True)
ap.add_argument("--daily-cap", type=int, default=5)
a = ap.parse_args()
repo = os.path.realpath(os.path.join(os.path.dirname(__file__), ".."))
out = os.path.realpath(a.out)
if out == repo or out.startswith(repo + os.sep):
    sys.exit(f"refusing: --out {out} is inside the repo; real data stays outside git")
os.makedirs(out, exist_ok=True)

posts, scores = [], {}
for line in open(a.jobs, encoding="utf-8"):
    if not line.strip():
        continue
    d = json.loads(line)
    wr = {"pass": "yes", "fail": "no"}.get(d.get("work_rights"), "unknown")
    rm = {"remote": True, "onsite": False, "hybrid": False}.get(d.get("remote"))
    pa = d.get("posted_at")
    posts.append({
        "posting_id": d["id"], "url": d.get("url") or "", "firm": d.get("company") or "", "title": d.get("title") or "",
        "source": d.get("source") or "jobindex", "fetched_at": d.get("status_checked_at") or "",
        "content_hash": hashlib.sha256(line.strip().encode()).hexdigest(), "open": d.get("status") == "open",
        "published_at": f"{pa}T00:00:00Z" if pa else None, "location": d.get("location"), "country": d.get("region"),
        "remote": rm, "work_permit": wr,
    })
    if isinstance(d.get("fit_score"), (int, float)):
        scores[d["id"]] = {"score": d["fit_score"], "kind": "index_fit_score"}

hist = []
for r in json.load(open(a.watchlist, encoding="utf-8"))["rows"]:
    st = r.get("watch_status")
    oc = "rejected" if st == "rejected" else "applied" if st in ("waiting", "parked") else None
    if oc and r.get("submitted_at"):
        hist.append({"firm": r["company"], "title": r["role"], "outcome": oc, "at": r["submitted_at"][:10] + "T00:00:00Z",
                     "src": "WATCHLIST.json"})
for line in open(a.tracker, encoding="utf-8"):
    c = [x.strip() for x in line.split("|")]
    if len(c) > 7 and c[6] == "Submitted" and re.match(r"\d{4}-\d{2}-\d{2}", c[7]):
        hist.append({"firm": c[1], "title": c[2], "outcome": "applied", "at": c[7][:10] + "T00:00:00Z",
                     "src": "TRACKER.md"})

w = lambda n, v: json.dump(v, open(os.path.join(out, n), "w"), indent=1)
w("postings.json", posts)
w("history.json", hist)
w("scores.json", {"note": "job index fit_score (det rubric in the index), not a model call", "scores": scores})
w("profile.json", {"max_age_days": 21, "daily_cap": a.daily_cap, "max_active_per_firm": 1, "reject_window_days": 90})
print(f"{len(posts)} postings, {len(scores)} scored, {len(hist)} history rows -> {out}")
