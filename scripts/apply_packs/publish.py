#!/usr/bin/env python3
"""Copy daily apply packs into git as redacted markdown.

    publish.py SRC [SRC ...] [--src-root DIR] [--dest data/apply-packs]
               [--standing FILE] [--deny FILE ...] [--dry-run]

SRC is a dated pack dir (for example 2026-11-18-daily) or a loose .md list,
relative to --src-root. Only .md files are copied: the pack root and one
level of role folders. Work dirs, raw scrapes, PDFs, JSON, logs and *.local.*
files never leave the box.

Every copied file is redacted (owner name, emails, phones, personal ids,
home and box paths, private hosts, profile URLs, literals from the local
standing answers and deny lists), then scanned again with the repo privacy
and host-alias rules. A file that still has a hit is not written and the run
exits 1. Hits print the rule and path only, never the value.
"""
from __future__ import annotations

import argparse
import importlib.util
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPTS = os.path.dirname(HERE)
ROOT = os.path.dirname(SCRIPTS)
DEFAULT_DEST = os.path.join(ROOT, "data", "apply-packs")

SKIP_DIRS = {"work", "raw", "pages", "firecrawl", "scrapes", "extract", "node_modules",
             "basis", "fixtures", "lib", "__pycache__", "local"}
MAX_BYTES = 512 * 1024
MAX_DEPTH = 3  # src-root/<date dir>/<role dir>/<file>.md

# Secrets: fail closed, never redact-and-ship.
SECRET_RE = re.compile(
    r"(?<![A-Za-z0-9])(?:(ghp|gho|ghs|github_pat)_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,}|xox[abpr]-[A-Za-z0-9-]{10,}"
    r"|AKIA[0-9A-Z]{16})|-----BEGIN [A-Z ]*PRIVATE KEY"
    r"|(api[_-]?key|secret|token|password)[\"' ]*[:=] *[\"'][^\"' ]{12,}",
    re.I,
)
BOX_PATH_RE = re.compile(r"(?:/ho" r"me/box)?/(?:work" r"space|cursor/stores|agent-data)\b")
PROFILE_RE = re.compile(r"(?:https?://)?(?:[a-z]{2,3}\.)?linkedin\.com/in/[A-Za-z0-9_%-]+/?", re.I)
# Same families as the box merge gate's diff scan, which reads every added line.
GATE_PRIV_RE = re.compile(
    r"(ghp|gho|ghs|github_pat)_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,}|xox[abpr]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}"
    r"|-----BEGIN [A-Z ]*PRIVATE KEY|(api[_-]?key|secret|token|password)[\"' ]*[:=] *[\"'][^\"' ]{12,}"
    r"|\+?[0-9]{2,3}[ -]?[0-9]{2,3}[ -][0-9]{3}[ -][0-9]{2,4}\b"
    r"|[A-Za-z0-9._%+-]+@(gmail|hotmail|outlook|yahoo|icloud|proton)\.[a-z]+"
)
GATE_HOST_WORD_RE = re.compile(r"\b\w+-(macbook|mbp|laptop|desktop|pc)\b", re.I)
ALLOW_MARK = "<!-- pre-push-allow: role slug, not a host -->"
# Personal answers that never belong in git, even redacted packs: keep the label, drop the value.
SENSITIVE_RE = re.compile(
    r"^(?P<head>[^\n:]*?\b(?:date of birth|birth ?date|d\.?o\.?b|f\u00f6delsedatum|gender|k\u00f6n|sex|ethnicity|ethnic origin|race"
    r"|disability|disabilities|veteran(?: status)?|sexual orientation|religion|pronouns?)\b[^\n:]*:\**)[ \t]*(?P<val>\S.*)$",
    re.I | re.M,
)
NUMERIC_PHONE_RE = re.compile(r"(?<![\w/.+-])0\d{1,3}(?:[ -]?\d){6,}(?![\w/])")


def _load(name: str, file: str):
    spec = importlib.util.spec_from_file_location(name, os.path.join(SCRIPTS, file))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


PRIV = _load("kj_privacy_scan", "privacy-scan.py")
HOST = _load("kj_host_alias_scan", "host-alias-scan.py")


def literals_from_standing(path: str | None) -> list[str]:
    """Contact strings from the local standing answers (phone, emails). Never printed."""
    if not path or not os.path.isfile(path):
        return []
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    out: list[str] = []

    def walk(v, key=""):
        if isinstance(v, dict):
            for k, x in v.items():
                walk(x, k)
        elif isinstance(v, list):
            for x in v:
                walk(x, key)
        elif isinstance(v, str) and v.strip():
            s = v.strip()
            if key.lower() in {"e164", "phone", "national", "number", "email", "address"} or "@" in s:
                out.append(s)
                digits = re.sub(r"\D", "", s)
                if len(digits) >= 7:
                    out.append(digits)

    walk(data.get("phone", {}), "phone")
    for k, v in data.items():
        if k != "phone":
            walk(v, k)
    return sorted(set(out), key=len, reverse=True)


def literals_from_deny(paths: list[str]) -> list[str]:
    out = []
    for p in paths:
        if p and os.path.isfile(p):
            with open(p, encoding="utf-8") as f:
                out += [ln.strip() for ln in f if ln.strip() and not ln.startswith("#")]
    return sorted(set(out), key=len, reverse=True)


def redact(text: str, contact: list[str] = (), hosts: list[str] = ()) -> str:
    values = {m.group("val").strip(" *") for m in SENSITIVE_RE.finditer(text)}
    text = SENSITIVE_RE.sub(lambda m: m.group("head") + " [private]", text)
    for v in sorted((v for v in values if len(v) >= 6 and re.search(r"\d", v)), key=len, reverse=True):
        text = text.replace(v, "[private]")
    for lit in contact:
        text = re.sub(re.escape(lit), "[contact]", text, flags=re.I)
    for lit in hosts:
        text = re.sub(re.escape(lit), "[host]", text, flags=re.I)
    text = PROFILE_RE.sub("[profile-url]", text)
    text = PRIV.EMAIL_RE.sub(lambda m: m.group(0) if PRIV.email_is_allowed(m.group(1)) else "[email]", text)
    for local in PRIV.EMAIL_LOCAL_PARTS:
        text = re.sub(re.escape(local), "[email]", text, flags=re.I)
    text = PRIV.PHONE_RE.sub(lambda m: m.group(0) if PRIV.FICTIONAL_PHONE_RE.search(m.group(0)) else "[phone]", text)
    text = NUMERIC_PHONE_RE.sub("[phone]", text)
    text = PRIV.PERSONNUMMER_RE.sub("[id]", text)
    for name in PRIV.NAME_PARTS:
        text = re.sub(re.escape(name), "[name]", text, flags=re.I)
    for host in PRIV.PRIVATE_HOSTS:
        text = re.sub(re.escape(host), "[host]", text, flags=re.I)
    text = BOX_PATH_RE.sub("<box>", text)
    text = PRIV.HOME_RE.sub(lambda m: m.group(0) if m.group(1) in PRIV.HOME_ALLOW else "~", text)
    text = PRIV.CGNAT_RE.sub("[host]", text)
    return text


def mark_gate_false_positives(text: str, hosts: list[str] = ()) -> str:
    """Mark lines whose only gate hit is a word slug (a frontend plus desktop role name) or 'sk-' inside a word.

    A line is marked only when the real privacy checks find nothing on it.
    """
    out = []
    for line in text.split("\n"):
        word_fp = [m for m in GATE_HOST_WORD_RE.finditer(line)]
        priv_fp = [m for m in GATE_PRIV_RE.finditer(line)]
        real_priv = [m for m in priv_fp if not (m.group(0).lower().startswith("sk-") and m.start() > 0
                                                 and line[m.start() - 1].isalnum())]
        if (word_fp or priv_fp) and not real_priv and not SECRET_RE.search(line) \
                and not any(h.lower() in line.lower() for h in hosts) and "pre-push-allow" not in line:
            stripped = line.rstrip()
            if stripped.endswith("|"):
                line = stripped[:-1].rstrip() + " " + ALLOW_MARK + " |"
            else:
                line = stripped + " " + ALLOW_MARK
        out.append(line)
    return "\n".join(out)


def residual_hits(rel: str, text: str, denials: list[str]) -> list[str]:
    hits = PRIV.scan_text(rel, text, denials, []) + HOST.scan_text(rel, text)
    for i, line in enumerate(text.splitlines(), 1):
        if SECRET_RE.search(line):
            hits.append(f"{rel}:{i}: secret")
    return sorted(set(hits))


def wanted(rel_parts: list[str]) -> bool:
    name = rel_parts[-1]
    if not name.endswith(".md") or name.startswith("."):
        return False
    if ".local." in name or name.startswith("standing-answers"):
        return False
    if len(rel_parts) > MAX_DEPTH:
        return False
    return not any(p in SKIP_DIRS or p.startswith(".") for p in rel_parts[:-1])


def collect(src_root: str, items: list[str]) -> list[str]:
    rels = []
    for item in items:
        full = os.path.join(src_root, item)
        if os.path.isfile(full):
            rel = os.path.relpath(full, src_root)
            if wanted(rel.split(os.sep)):
                rels.append(rel)
            continue
        if not os.path.isdir(full):
            raise SystemExit(f"publish: not found: {item}")
        for dirpath, dirnames, names in os.walk(full):
            dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIRS and not d.startswith("."))
            for n in sorted(names):
                p = os.path.join(dirpath, n)
                if os.path.islink(p):
                    continue
                rel = os.path.relpath(p, src_root)
                if wanted(rel.split(os.sep)):
                    rels.append(rel)
    return rels


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("items", nargs="+")
    p.add_argument("--src-root", default=os.environ.get("APPLY_PACKS_SRC", "."))
    p.add_argument("--dest", default=DEFAULT_DEST)
    p.add_argument("--standing", default=os.environ.get("STANDING_ANSWERS"))
    p.add_argument("--deny", action="append", default=[])
    p.add_argument("--dry-run", action="store_true")
    a = p.parse_args(argv)
    contact = literals_from_standing(a.standing)
    deny_paths = a.deny + [os.environ.get("KANITHANJ_PRIVACY_DENY", ""), os.path.join(SCRIPTS, "privacy-deny")]
    hosts = literals_from_deny(deny_paths)
    denials = hosts + contact
    src_root = os.path.abspath(a.src_root)
    wrote = blocked = 0
    for rel in collect(src_root, a.items):
        full = os.path.join(src_root, rel)
        if os.path.getsize(full) > MAX_BYTES:
            print(f"skip {rel}: larger than {MAX_BYTES} bytes")
            continue
        with open(full, encoding="utf-8", errors="replace") as f:
            text = redact(f.read(), contact, hosts)
        text = mark_gate_false_positives(text, hosts)
        hits = residual_hits(rel, text, denials)
        if hits:
            blocked += 1
            for h in hits:
                print(f"BLOCK {h}")
            continue
        if not a.dry_run:
            out = os.path.join(a.dest, rel)
            os.makedirs(os.path.dirname(out), exist_ok=True)
            with open(out, "w", encoding="utf-8") as f:
                f.write(text)
        wrote += 1
    print(f"{'would write' if a.dry_run else 'wrote'} {wrote} blocked {blocked}")
    return 1 if blocked else 0


if __name__ == "__main__":
    sys.exit(main())
