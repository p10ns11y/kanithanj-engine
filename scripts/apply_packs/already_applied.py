#!/usr/bin/env python3
"""Block a pack when company+role or posting_id was already applied.

Sources: TRACKER.md (markdown tables) and the kanithanj ledger (JSONL).
A non-zero exit means the pack is blocked. Prints file and reason only,
never contact details or other personal data.

    already_applied.py [--tracker FILE] [--ledger FILE] PACK.md [...]
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
from urllib.parse import parse_qsl, urlencode

# Ledger/tracker statuses that mean an application already went out, or a
# later outcome of one (rejected, withdrawn, interview, offer).
APPLIED_PREFIXES = (
    "submitted",
    "rejected",
    "withdrawn",
    "withdraw",
    "offer",
    "interview",
    "hired",
    "accepted",
    "declined",
)
# Not yet applied. "Ready to submit" and "Queued, packed" start with these.
OPEN_PREFIXES = (
    "prepared",
    "ready",
    "queued",
    "drafted",
    "packed",
    "skipped",
    "skip",
    "open",
)

UUID_RE = re.compile(
    r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}",
    re.I,
)
JOB_NUM_RE = re.compile(r"/jobs/(\d+)")


def norm_text(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", (s or "").lower()).strip()


# Query keys that name a job. Tracking keys (utm_*, gh_src, ref, source,
# lever-source, and any other key) are dropped. Kept keys are lowercased and sorted.
JOB_QUERY_KEYS = (
    "ashby_jid",
    "career_job_req_id",
    "gh_jid",
    "jid",
    "job_id",
    "jobid",
    "req",
    "reqid",
    "requisitionid",
)


def link_key(link: str) -> str:
    """Canonical posting URL: keep job query keys, drop tracking, hash, slash, /application."""
    s = (link or "").strip()
    if not s:
        return ""
    s = s.split("#", 1)[0]
    query = ""
    if "?" in s:
        s, query = s.split("?", 1)
    s = s.rstrip("/")
    if s.endswith("/application"):
        s = s[: -len("/application")].rstrip("/")
    kept = []
    seen = set()
    for raw_key, value in parse_qsl(query, keep_blank_values=True):
        key = raw_key.lower()
        if key in JOB_QUERY_KEYS and value and key not in seen:
            kept.append((key, value))
            seen.add(key)
    kept.sort()
    if kept:
        return s + "?" + urlencode(kept)
    return s


def posting_id(url: str) -> str:
    """Stable id: UUID, /jobs/<n>, a kept job query value, or the canonical URL."""
    key = link_key(url)
    if not key:
        return ""
    path = key.split("?", 1)[0]
    m = UUID_RE.search(path)
    if m:
        return m.group(0).lower()
    m = JOB_NUM_RE.search(path)
    if m:
        return m.group(1)
    if "?" in key:
        for _name, value in parse_qsl(key.split("?", 1)[1]):
            if value:
                return value
    return key


def company_role_key(company: str, role: str) -> str:
    return f"{norm_text(company)}|{norm_text(role)}"


def is_applied_status(status: str, *, ledger: bool) -> bool:
    s = (status or "").strip().lower()
    if not s or s in {"-", "status"}:
        return False
    if any(s.startswith(p) for p in OPEN_PREFIXES):
        return False
    if any(s.startswith(p) for p in APPLIED_PREFIXES):
        return True
    # Ledger rows use short tokens; anything other than an open status
    # is treated as already applied, matching kanithanj-autoapply.
    return bool(ledger)


def parse_pack(text: str) -> dict:
    company = role = ""
    posting = apply_url = ""
    for line in text.splitlines():
        raw = line.strip()
        if raw.startswith("# ") and not company:
            title = raw[2:].strip()
            if " - " in title:
                company, role = title.split(" - ", 1)
            else:
                company = title
            continue
        low = raw.lower()
        if low.startswith("posting:"):
            posting = raw.split(":", 1)[1].strip()
        elif low.startswith("apply:"):
            apply_url = raw.split(":", 1)[1].strip()
        elif low.startswith("company:"):
            company = company or raw.split(":", 1)[1].strip()
        elif low.startswith("role:"):
            role = role or raw.split(":", 1)[1].strip()
    url = posting or apply_url
    return {
        "company": company.strip(),
        "role": role.strip(),
        "url": url,
        "posting_id": posting_id(url),
    }


def _table_rows(text: str) -> list[dict]:
    rows = []
    header = None
    for line in text.splitlines():
        if not line.startswith("|"):
            header = None
            continue
        cols = [c.strip() for c in line.strip().strip("|").split("|")]
        if not cols:
            continue
        if all(set(c) <= set("-: ") and c for c in cols):
            continue
        low = [c.lower() for c in cols]
        if "company" in low and "role" in low:
            header = low
            continue
        if not header or len(cols) < len(header):
            continue
        rec = {header[i]: cols[i] for i in range(len(header))}
        rows.append(rec)
    return rows


def load_tracker(path: str) -> list[dict]:
    if not path or not os.path.isfile(path):
        return []
    with open(path, encoding="utf-8") as f:
        text = f.read()
    out = []
    for rec in _table_rows(text):
        company = rec.get("company", "")
        role = rec.get("role", "")
        url = rec.get("apply url") or rec.get("posting") or rec.get("url") or rec.get("link") or ""
        status = rec.get("status", "")
        if not is_applied_status(status, ledger=False):
            continue
        out.append(
            {
                "company": company,
                "role": role,
                "posting_id": posting_id(url),
                "cr": company_role_key(company, role),
                "source": "tracker",
            }
        )
    return out


def load_ledger(path: str) -> list[dict]:
    if not path or not os.path.isfile(path):
        return []
    out = []
    with open(path, encoding="utf-8") as f:
        for i, line in enumerate(f, 1):
            line = line.strip()
            if not line:
                continue
            try:
                rec = json.loads(line)
            except json.JSONDecodeError:
                raise SystemExit(f"already_applied: ledger line {i} is not JSON")
            status = rec.get("status") or rec.get("stage") or ""
            if not is_applied_status(status, ledger=True):
                continue
            company = rec.get("company") or ""
            role = rec.get("role") or ""
            url = rec.get("link") or rec.get("apply_url") or rec.get("apply-url") or ""
            out.append(
                {
                    "company": company,
                    "role": role,
                    "posting_id": posting_id(url),
                    "cr": company_role_key(company, role),
                    "source": "ledger",
                }
            )
    return out


def discover_tracker() -> str | None:
    env = os.environ.get("KANITHANJ_TRACKER")
    if env and os.path.isfile(env):
        return env
    here = os.path.dirname(os.path.abspath(__file__))
    candidates = [
        os.path.join(here, "TRACKER.md"),
        os.path.join(os.path.dirname(here), "apply-packs", "TRACKER.md"),
    ]
    root = here
    for _ in range(6):
        root = os.path.dirname(root)
        candidates.append(os.path.join(root, "data", "apply-packs", "TRACKER.md"))
        if os.path.isdir(os.path.join(root, ".git")):
            break
    for c in candidates:
        if os.path.isfile(c):
            return c
    return None


def discover_ledger() -> str | None:
    env = os.environ.get("KANITHANJ_LEDGER")
    if env and os.path.isfile(env):
        return env
    return None


def match_reason(pack: dict, applied: list[dict]) -> str | None:
    pid = pack.get("posting_id") or ""
    cr = company_role_key(pack.get("company", ""), pack.get("role", ""))
    for row in applied:
        if pid and row["posting_id"] and row["posting_id"] == pid:
            return f"already applied (posting_id, {row['source']})"
        if cr and row["cr"] and row["cr"] == cr:
            return f"already applied (company+role, {row['source']})"
    return None


def check_pack(text: str, applied: list[dict]) -> str | None:
    return match_reason(parse_pack(text), applied)


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("packs", nargs="+")
    p.add_argument("--tracker")
    p.add_argument("--ledger")
    args = p.parse_args(argv)
    if args.tracker and not os.path.isfile(args.tracker):
        print("already_applied: tracker not found", file=sys.stderr)
        return 1
    if args.ledger and not os.path.isfile(args.ledger):
        print("already_applied: ledger not found", file=sys.stderr)
        return 1
    tracker = args.tracker if args.tracker is not None else discover_tracker()
    ledger = args.ledger if args.ledger is not None else discover_ledger()
    if not ledger:
        print("already_applied: ledger not found", file=sys.stderr)
        return 1
    if not tracker:
        print("already_applied: no TRACKER.md; cannot check", file=sys.stderr)
        return 1
    try:
        applied = load_tracker(tracker) + load_ledger(ledger)
    except SystemExit:
        raise
    except OSError as e:
        print(f"already_applied: {e}", file=sys.stderr)
        return 1
    bad = 0
    for f in args.packs:
        try:
            with open(f, encoding="utf-8") as fh:
                text = fh.read()
        except OSError as e:
            print(f"{f}: {e}")
            bad += 1
            continue
        reason = check_pack(text, applied)
        if reason:
            print(f"{f}: {reason}")
            bad += 1
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
