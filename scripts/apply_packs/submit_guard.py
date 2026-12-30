#!/usr/bin/env python3
"""Refuse a submit that is not on the approved batch list, or whose posting changed.

    submit_guard.py --bundle DIR --pack PACK --ledger FILE [--current-posting FILE]
    submit_guard.py --approved FILE --pack PACK --ledger FILE [--current-posting FILE]

BATCH-APPROVED.md must be dated and list one pack path per line. An optional
posting_id and fingerprint may follow on the same line. A non-zero exit
stops before Submit. The ledger is required (`--ledger` or KANITHANJ_LEDGER)
and must exist. A passing run claims the posting identity beside the list
and beside the ledger; a later run, including after a crash, refuses that
posting. Prints the reason only, never posting bodies or personal data.
"""
from __future__ import annotations

import argparse
import errno
import fcntl
import hashlib
import json
import os
import re
import sys

# Reuse posting_id / parse_pack from already_applied when present
# (same folder in this repo). Fall back to a local copy so this script can
# land on its own branch.
try:
    from already_applied import parse_pack, posting_id, link_key  # type: ignore
except ImportError:
    from urllib.parse import parse_qsl, urlencode

    UUID_RE = re.compile(
        r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}",
        re.I,
    )
    JOB_NUM_RE = re.compile(r"/jobs/(\d+)")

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
    """Bundle-relative paths used to match a line in the approved list.

    Only exact relative paths (from the bundle root or its apply-packs/
    directory) match. A shared folder name is not enough.
    """
    keys = set()
    raw = pack_arg.rstrip("/")
    abs_pack = os.path.abspath(raw)
    if os.path.isfile(abs_pack) and os.path.basename(abs_pack) == "PACK.md":
        abs_pack = os.path.dirname(abs_pack)
        raw = abs_pack
    if bundle:
        bundle = os.path.abspath(bundle)
        for base in (bundle, os.path.join(bundle, "apply-packs")):
            try:
                rel = os.path.relpath(abs_pack if os.path.exists(abs_pack) else raw, base)
            except ValueError:
                continue
            if not rel.startswith(".."):
                keys.add(rel.replace(os.sep, "/"))
    # If the caller already passed a relative pack path, keep it as written.
    if not os.path.isabs(raw):
        keys.add(raw.replace(os.sep, "/"))
    return {k.rstrip("/") for k in keys if k and k != "."}


def find_entry(keys: set[str], entries: list[dict]) -> dict | None:
    for e in entries:
        path = e["path"].replace("\\", "/").rstrip("/")
        if path in keys:
            return e
    return None


def load_pack(pack_arg: str) -> tuple[str, dict]:
    path = pack_arg
    if os.path.isdir(path):
        path = os.path.join(path, "PACK.md")
    with open(path, encoding="utf-8") as f:
        text = f.read()
    return path, parse_pack(text)



PLACEHOLDER_RE = re.compile(r"\[PLACEHOLDER\]|\[QUESTION FOR HIM\]")


def leftover_placeholders(pack_arg: str) -> bool:
    path = pack_arg
    names = ("PACK.md", "SUBMIT-READY.md", "CLAIMS.md")
    files = []
    if os.path.isdir(path):
        files = [os.path.join(path, n) for n in names]
    else:
        files = [path]
        parent = os.path.dirname(path)
        files.extend(os.path.join(parent, n) for n in names if os.path.join(parent, n) != path)
    seen = set()
    for f in files:
        if f in seen or not os.path.isfile(f):
            continue
        seen.add(f)
        with open(f, encoding="utf-8") as fh:
            if PLACEHOLDER_RE.search(fh.read()):
                return True
    return False


def norm_name(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", (s or "").lower()).strip()


def admit_submit(approved: set[str], attempted: set[str], recorded: set[str], role: str) -> str:
    if role not in approved:
        return "unapproved"
    if role in recorded:
        return "recorded"
    if role in attempted:
        return "attempted"
    return "claim"


def posting_key(pack: dict) -> str:
    """Claim identity: normalized company plus posting id or canonical URL."""
    company = norm_name(pack.get("company") or "")
    ident = pack.get("posting_id") or posting_id(pack.get("url") or "") or link_key(pack.get("url") or "")
    if not company or not ident:
        raise ValueError("pack has no posting identity")
    return f"{company}|{ident}"


def claim_aliases(pack: dict) -> list[str]:
    """Company key plus company-independent posting id and canonical URL."""
    keys = [posting_key(pack)]
    pid = pack.get("posting_id") or posting_id(pack.get("url") or "")
    url = link_key(pack.get("url") or "")
    if pid:
        keys.append(f"id|{pid}")
    if url:
        keys.append(f"url|{url}")
    out = []
    for key in keys:
        if key not in out:
            out.append(key)
    return out


def attempt_dir(approved_path: str) -> str:
    return os.path.join(os.path.dirname(os.path.abspath(approved_path)), "BATCH-ATTEMPTS")


def ledger_attempt_dir(ledger_path: str) -> str:
    return os.path.join(os.path.dirname(os.path.abspath(ledger_path)), "BATCH-ATTEMPTS")


def attempt_file(directory: str, key: str) -> str:
    name = hashlib.sha256(key.encode("utf-8")).hexdigest()
    return os.path.join(directory, name)


def load_attempt_dir(directory: str) -> set[str]:
    if not os.path.isdir(directory):
        return set()
    found = set()
    for name in os.listdir(directory):
        path = os.path.join(directory, name)
        if not os.path.isfile(path):
            continue
        with open(path, encoding="utf-8") as f:
            key = f.read().strip()
        if key:
            found.add(key)
    return found


def load_attempts(approved_path: str, ledger_path: str) -> set[str]:
    found = load_attempt_dir(attempt_dir(approved_path))
    ledger_dir = ledger_attempt_dir(ledger_path)
    if ledger_dir != attempt_dir(approved_path):
        found.update(load_attempt_dir(ledger_dir))
    return found


_FULLFSYNC_UNSUPPORTED = {
    errno.EINVAL,
    errno.ENOTTY,
    errno.EOPNOTSUPP,
    getattr(errno, "ENOTSUP", errno.EOPNOTSUPP),
}


def durable_sync(fd: int) -> None:
    full = getattr(fcntl, "F_FULLFSYNC", None)
    if full is not None:
        try:
            fcntl.fcntl(fd, full)
            return
        except OSError as e:
            if e.errno not in _FULLFSYNC_UNSUPPORTED:
                raise
    os.fsync(fd)


def fsync_dir(path: str) -> None:
    fd = os.open(path, os.O_RDONLY)
    try:
        durable_sync(fd)
    finally:
        os.close(fd)


def claim_attempt(directory: str, key: str) -> bool:
    if not key or "\n" in key:
        raise ValueError("bad claim key")
    os.makedirs(directory, exist_ok=True)
    try:
        fd = os.open(attempt_file(directory, key), os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o644)
    except FileExistsError:
        return False
    try:
        os.write(fd, (key + "\n").encode("utf-8"))
        durable_sync(fd)
    finally:
        os.close(fd)
    fsync_dir(directory)
    fsync_dir(os.path.dirname(directory))
    return True


def resolve_ledger(cli_ledger: str | None) -> str:
    path = cli_ledger if cli_ledger is not None else os.environ.get("KANITHANJ_LEDGER")
    if not path:
        raise ValueError("ledger required: set --ledger or KANITHANJ_LEDGER")
    if not os.path.isfile(path):
        raise ValueError("ledger not found")
    return path


def role_recorded(ledger_path: str, pack: dict) -> bool:
    want_url = link_key(pack.get("url") or "")
    want_id = pack.get("posting_id") or ""
    want_names = f"{norm_name(pack.get('company') or '')}|{norm_name(pack.get('role') or '')}"
    with open(ledger_path, encoding="utf-8") as f:
        for i, line in enumerate(f, 1):
            line = line.strip()
            if not line:
                continue
            try:
                rec = json.loads(line)
            except json.JSONDecodeError as e:
                raise ValueError(f"ledger line {i} is not JSON") from e
            if not isinstance(rec, dict):
                raise ValueError(f"ledger line {i} is not an object")
            status = str(rec.get("status") or "").strip().lower()
            if status == "prepared":
                continue
            link = link_key(str(rec.get("link") or rec.get("apply_url") or ""))
            if want_url and link and want_url == link:
                return True
            if want_id and posting_id(link) == want_id:
                return True
            names = f"{norm_name(str(rec.get('company') or ''))}|{norm_name(str(rec.get('role') or ''))}"
            if want_names != "|" and names == want_names:
                return True
    return False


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
    if leftover_placeholders(pack_arg):
        return "leftover placeholder"
    return None


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--bundle")
    p.add_argument("--approved")
    p.add_argument("--pack", required=True)
    p.add_argument("--current-posting", help="file with the live posting body, or a posting URL")
    p.add_argument("--ledger", help="ledger JSONL; required unless KANITHANJ_LEDGER is set")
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
        if reason:
            print(f"submit_guard: {reason}")
            return 1
        _date, entries = parse_approved(approved_text)
        entry = find_entry(pack_lookup_keys(pack_arg, args.bundle), entries)
        if entry is None:
            print("submit_guard: pack not on BATCH-APPROVED.md")
            return 1
        _pack_path, pack = load_pack(pack_arg)
        ledger_path = resolve_ledger(args.ledger)
        key = posting_key(pack)
        aliases = claim_aliases(pack)
        recorded = {key} if role_recorded(ledger_path, pack) else set()
        attempted = load_attempts(approved_path, ledger_path)
        decision = admit_submit(
            {key} if entry is not None else set(),
            attempted,
            recorded,
            key,
        )
        if decision == "recorded":
            print("submit_guard: already recorded")
            return 1
        if decision != "claim" or any(alias in attempted for alias in aliases):
            print("submit_guard: already attempted")
            return 1
        pack_claim = f"pack|{entry['path']}"
        if pack_claim in attempted:
            print("submit_guard: already attempted")
            return 1
        batch_dir = attempt_dir(approved_path)
        if not claim_attempt(batch_dir, pack_claim):
            print("submit_guard: already attempted")
            return 1
        for alias in aliases:
            if not claim_attempt(batch_dir, alias):
                print("submit_guard: already attempted")
                return 1
        ledger_dir = ledger_attempt_dir(ledger_path)
        if ledger_dir != batch_dir:
            for alias in aliases:
                if not claim_attempt(ledger_dir, alias):
                    print("submit_guard: already attempted")
                    return 1
    except (OSError, ValueError) as e:
        print(f"submit_guard: {e}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
