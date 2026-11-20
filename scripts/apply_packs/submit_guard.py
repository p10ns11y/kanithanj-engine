#!/usr/bin/env python3
"""Refuse a submit that is not on the approved batch list, or whose posting changed.

    submit_guard.py --bundle DIR --pack PACK [--current-posting FILE]
    submit_guard.py --approved FILE --pack PACK [--current-posting FILE]

BATCH-APPROVED.md must be dated and list one pack path per line. An optional
posting_id and fingerprint may follow on the same line. A non-zero exit
stops before Submit. Prints the reason only, never posting bodies or
personal data.
"""
from __future__ import annotations

import argparse
import hashlib
import os
import re
import sys

# Reuse posting_id / parse_pack from the already-applied gate when present
# (same folder in this repo). Fall back to a local copy so this script can
# land on its own branch.
try:
    from already_applied import parse_pack, posting_id, link_key  # type: ignore
except ImportError:
    UUID_RE = re.compile(
        r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}",
        re.I,
    )
    JOB_NUM_RE = re.compile(r"/jobs/(\d+)")

    def link_key(link: str) -> str:
        s = (link or "").strip()
        if not s:
            return ""
        if any(ch in s for ch in "?#"):
            s = re.split(r"[?#]", s, maxsplit=1)[0]
        s = s.rstrip("/")
        if s.endswith("/application"):
            s = s[: -len("/application")].rstrip("/")
        return s

    def posting_id(url: str) -> str:
        key = link_key(url)
        if not key:
            return ""
        m = UUID_RE.search(key)
        if m:
            return m.group(0).lower()
        m = JOB_NUM_RE.search(key)
        if m:
            return m.group(1)
        return key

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
        url = posting or apply_url
        return {
            "company": company.strip(),
            "role": role.strip(),
            "url": url,
            "posting_id": posting_id(url),
        }

DATE_RE = re.compile(
    r"(?:^#?\s*(?:approved|date)\s*:\s*(\d{4}-\d{2}-\d{2})\b)"
    r"|(?:batch approved\s+(\d{4}-\d{2}-\d{2}))",
    re.I,
)


def fingerprint(text: str) -> str:
    norm = re.sub(r"\s+", " ", (text or "").strip()).lower()
    return hashlib.sha256(norm.encode("utf-8")).hexdigest()


def parse_approved(text: str) -> tuple[str, list[dict]]:
    date = None
    entries = []
    for raw in text.splitlines():
        m = DATE_RE.search(raw)
        if m and date is None:
            date = m.group(1) or m.group(2)
        s = raw.strip()
        if not s or s.startswith("#"):
            continue
        if re.fullmatch(r"(?:approved|date)\s*:\s*\d{4}-\d{2}-\d{2}", s, re.I):
            continue
        parts = s.split()
        path = parts[0].rstrip("/")
        pid = parts[1] if len(parts) > 1 else ""
        fp = parts[2] if len(parts) > 2 else ""
        entries.append({"path": path, "posting_id": pid, "fingerprint": fp})
    if not date:
        raise ValueError("BATCH-APPROVED.md has no date")
    if not entries:
        raise ValueError("BATCH-APPROVED.md has no pack paths")
    return date, entries


def pack_lookup_keys(pack_arg: str, bundle: str | None) -> set[str]:
    """Relative forms used to match a line in the approved list."""
    keys = set()
    raw = pack_arg.rstrip("/")
    keys.add(raw)
    keys.add(os.path.basename(raw))
    abs_pack = os.path.abspath(raw)
    keys.add(abs_pack)
    if os.path.isfile(abs_pack) and os.path.basename(abs_pack) == "PACK.md":
        abs_pack = os.path.dirname(abs_pack)
        keys.add(abs_pack)
        keys.add(os.path.basename(abs_pack))
        raw = abs_pack
    if bundle:
        bundle = os.path.abspath(bundle)
        for base in (bundle, os.path.join(bundle, "apply-packs")):
            try:
                rel = os.path.relpath(abs_pack if os.path.exists(abs_pack) else raw, base)
            except ValueError:
                continue
            if not rel.startswith(".."):
                keys.add(rel)
                keys.add(rel.replace(os.sep, "/"))
    # Also the last two path segments (day/slug)
    parts = os.path.normpath(raw).split(os.sep)
    if len(parts) >= 2:
        keys.add("/".join(parts[-2:]))
    return {k.replace("\\", "/").rstrip("/") for k in keys if k and k != "."}


def find_entry(keys: set[str], entries: list[dict]) -> dict | None:
    for e in entries:
        path = e["path"].replace("\\", "/").rstrip("/")
        if path in keys or os.path.basename(path) in keys:
            return e
    return None


def load_pack(pack_arg: str) -> tuple[str, dict]:
    path = pack_arg
    if os.path.isdir(path):
        path = os.path.join(path, "PACK.md")
    with open(path, encoding="utf-8") as f:
        text = f.read()
    return path, parse_pack(text)


def check(pack_arg: str, approved_text: str, current_posting: str | None, bundle: str | None) -> str | None:
    """Return a refusal reason, or None if the submit may go ahead."""
    try:
        _date, entries = parse_approved(approved_text)
    except ValueError as e:
        return str(e)
    keys = pack_lookup_keys(pack_arg, bundle)
    entry = find_entry(keys, entries)
    if entry is None:
        return "pack not on BATCH-APPROVED.md"
    _, pack = load_pack(pack_arg)
    listed_id = entry["posting_id"]
    pack_id = pack.get("posting_id") or ""
    if listed_id and pack_id and listed_id != pack_id:
        return "posting changed (posting_id)"
    if current_posting is not None:
        current_id = posting_id(current_posting) if current_posting.strip().startswith("http") and "\n" not in current_posting.strip() else ""
        # A URL-only current value compares as an id; otherwise fingerprint the body.
        if current_id:
            expected = listed_id or pack_id
            if expected and current_id != expected:
                return "posting changed (posting_id)"
        else:
            fp = fingerprint(current_posting)
            expected_fp = entry["fingerprint"]
            if expected_fp and fp != expected_fp:
                return "posting changed"
    elif entry["fingerprint"]:
        # Listed fingerprint but no current posting was supplied: cannot confirm
        # it is unchanged, so refuse.
        return "posting changed (no current posting to compare)"
    return None


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--bundle")
    p.add_argument("--approved")
    p.add_argument("--pack", required=True)
    p.add_argument("--current-posting", help="file with the live posting body, or a posting URL")
    args = p.parse_args(argv)
    approved_path = args.approved
    if not approved_path:
        if not args.bundle:
            print("submit_guard: need --bundle or --approved", file=sys.stderr)
            return 1
        approved_path = os.path.join(args.bundle, "BATCH-APPROVED.md")
    if not os.path.isfile(approved_path):
        print("submit_guard: BATCH-APPROVED.md not found")
        return 1
    pack_arg = args.pack
    if not os.path.exists(pack_arg):
        print("submit_guard: pack not found")
        return 1
    with open(approved_path, encoding="utf-8") as f:
        approved_text = f.read()
    current = None
    if args.current_posting:
        if os.path.isfile(args.current_posting):
            with open(args.current_posting, encoding="utf-8") as f:
                current = f.read()
        else:
            current = args.current_posting
    try:
        reason = check(pack_arg, approved_text, current, args.bundle)
    except OSError as e:
        print(f"submit_guard: {e}")
        return 1
    if reason:
        print(f"submit_guard: {reason}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
