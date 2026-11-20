#!/usr/bin/env python3
"""Scan tracked text for personal data, home or box paths, private hosts, and phones.

Synthetic fixtures may use example.com, example.org or example.test addresses.
Known fictional phone ranges used in this repo (+99, +1 555, all-zero +46 70) are ignored.
Pre-existing hits are listed in scripts/privacy-allow (rule, then path prefix).
Optional extra literals can be added in scripts/privacy-deny (gitignored locally).
"""
from __future__ import annotations

import argparse
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HOME_ALLOW = {"user", "username", "ubuntu", "runner"}
TEXT_EXT = {
    ".md", ".mjs", ".js", ".cjs", ".ts", ".tsx", ".rs", ".json", ".jsonl",
    ".yml", ".yaml", ".sh", ".toml", ".txt", ".html", ".css", ".py", ".typ",
}
SKIP_HOST_FILES = {"scripts/gate.sh", "scripts/privacy-scan.py", "scripts/host-alias-scan.py"}
PRIVATE_HOSTS = ["mza" + "pan"]
NAME_PARTS = ["Pera" + "manathan", "Sathya" + "moorthy"]
EMAIL_LOCAL_PARTS = ["sathyam" + "." + "peram"]

# Domain must start with a letter; TLD is letters only, so npm versions like sans@1.1.0 do not match.
EMAIL_RE = re.compile(r"[\w.+-]+@([A-Za-z][\w-]*(?:\.[A-Za-z]{2,})+)")
ALLOWED_EMAIL_DOMAINS = (
    "users.noreply.github.com",
    "example.com",
    "example.org",
    "example.test",
    "example",
)


def email_is_allowed(domain: str) -> bool:
    d = domain.lower().rstrip(".")
    return any(d == a or d.endswith("." + a) for a in ALLOWED_EMAIL_DOMAINS)
PHONE_RE = re.compile(r"(?<![\w/.+-])\+\d{1,3}(?:[ -]?\d){7,}(?![\w/])")
# Fictional numbers already used in this repo's tests and fixtures.
FICTIONAL_PHONE_RE = re.compile(
    r"""
    \+99\b
    | \+1[- ]?555\b
    | \b555[- ]01\d{2}\b
    | \+46[ -]?70[ -]?000[ -]?00[ -]?00
    | \(099\)
    | \b099[-. ]
    """,
    re.VERBOSE,
)
HOME_RE = re.compile(r"/(?:home|Users)/([A-Za-z0-9._-]+)")
BOX_RE = re.compile(r"/(?:workspace|cursor/stores|agent-data)\b")
CGNAT_RE = re.compile(r"\b100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b")
PERSONNUMMER_RE = re.compile(r"\b\d{6}[-+]\d{4}\b")


def git_files(root: str) -> list[str]:
    listed = subprocess.run(
        ["git", "ls-files", "-z", "-c", "-o", "--exclude-standard"],
        cwd=root, capture_output=True, check=False,
    )
    if listed.returncode != 0:
        print(listed.stderr.decode() or "git ls-files failed", file=sys.stderr)
        sys.exit(listed.returncode or 1)
    return [p for p in listed.stdout.decode().split("\0") if p]


def deny_literals(path: str) -> list[str]:
    if not os.path.isfile(path):
        return []
    return [ln.strip() for ln in open(path, encoding="utf-8") if ln.strip() and not ln.startswith("#")]


def load_allows(path: str) -> list[tuple[str, str]]:
    if not os.path.isfile(path):
        return []
    out = []
    for raw in open(path, encoding="utf-8"):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if "\t" not in line:
            raise SystemExit(f"privacy-allow: need rule<TAB>path, got {line!r}")
        rule, prefix = line.split("\t", 1)
        out.append((rule.strip(), prefix.strip()))
    return out


def allowed(rel: str, rule: str, allows: list[tuple[str, str]]) -> bool:
    return any(r in ("*", rule) and (rel == prefix or rel.startswith(prefix)) for r, prefix in allows)


def scan_text(rel: str, text: str, denials: list[str], allows: list[tuple[str, str]]) -> list[str]:
    hits = []
    skip_host = rel in SKIP_HOST_FILES
    for i, line in enumerate(text.splitlines(), 1):
        lower = line.lower()
        if not skip_host:
            for host in PRIVATE_HOSTS:
                if host in lower and not allowed(rel, "private-host", allows):
                    hits.append(f"{rel}:{i}: private-host")
            for name in NAME_PARTS:
                if name.lower() in lower and not allowed(rel, "name-variant", allows):
                    hits.append(f"{rel}:{i}: name-variant")
            for local in EMAIL_LOCAL_PARTS:
                if local in lower and not allowed(rel, "email-local", allows):
                    hits.append(f"{rel}:{i}: email-local")
        for m in HOME_RE.finditer(line):
            if m.group(1) not in HOME_ALLOW and not allowed(rel, "home-path", allows):
                hits.append(f"{rel}:{i}: home-path")
        if BOX_RE.search(line) and not allowed(rel, "box-path", allows):
            hits.append(f"{rel}:{i}: box-path")
        if CGNAT_RE.search(line) and not allowed(rel, "cgnat-ip", allows):
            hits.append(f"{rel}:{i}: cgnat-ip")
        if any(not email_is_allowed(m.group(1)) for m in EMAIL_RE.finditer(line)) and not allowed(rel, "email", allows):
            hits.append(f"{rel}:{i}: email")
        if PHONE_RE.search(line) and not FICTIONAL_PHONE_RE.search(line) and not allowed(rel, "phone", allows):
            hits.append(f"{rel}:{i}: phone")
        if PERSONNUMMER_RE.search(line) and not allowed(rel, "personnummer", allows):
            hits.append(f"{rel}:{i}: personnummer")
        for lit in denials:
            if lit.lower() in lower and not allowed(rel, "deny-list", allows):
                hits.append(f"{rel}:{i}: deny-list")
    return hits


# Local-only files (standing answers hold a phone number). Caught by name even if force-added.
LOCAL_FILE_RE = re.compile(r"(^|/)(standing-answers[^/]*\.json|[^/]+\.local\.[^/]+)$", re.I)


def scan_file(root: str, rel: str, denials: list[str], allows: list[tuple[str, str]]) -> list[str]:
    full = os.path.join(root, rel)
    if LOCAL_FILE_RE.search(rel.replace(os.sep, "/")) and not allowed(rel, "local-file", allows):
        return [f"{rel}: local-file"]
    if os.path.islink(full):
        return [f"{rel}: symlink"]
    if allowed(rel, "*", allows):
        return []
    ext = os.path.splitext(rel)[1].lower()
    if ext == ".pdf":
        try:
            r = subprocess.run(
                ["pdftotext", "-q", "-layout", full, "-"],
                capture_output=True, check=False,
            )
        except FileNotFoundError:
            return [f"{rel}: unreadable-pdf"]
        if r.returncode != 0:
            return [f"{rel}: unreadable-pdf"]
        return scan_text(rel, r.stdout.decode("utf-8", "replace"), denials, allows)
    if ext not in TEXT_EXT and not rel.endswith("Dockerfile"):
        return []
    try:
        data = open(full, "rb").read()
    except OSError:
        return []
    if b"\0" in data:
        return []
    return scan_text(rel, data.decode("utf-8", "replace"), denials, allows)


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("paths", nargs="*")
    p.add_argument("--root", default=ROOT)
    p.add_argument("--all", action="store_true", help="scan git-tracked and untracked text files")
    p.add_argument("--deny", default=os.environ.get("KANITHANJ_PRIVACY_DENY"))
    p.add_argument("--allow", default=None)
    args = p.parse_args(argv)
    root = os.path.abspath(args.root)
    deny_path = args.deny or os.path.join(root, "scripts", "privacy-deny")
    allow_path = args.allow or os.path.join(root, "scripts", "privacy-allow")
    denials = deny_literals(deny_path)
    allows = load_allows(allow_path)
    files = git_files(root) if args.all else []
    for path in args.paths:
        full = path if os.path.isabs(path) else os.path.join(root, path)
        if os.path.isdir(full):
            for dirpath, _, names in os.walk(full):
                for name in names:
                    files.append(os.path.relpath(os.path.join(dirpath, name), root))
        else:
            files.append(os.path.relpath(full, root))
    seen = set()
    ordered = []
    for f in files:
        if f not in seen:
            seen.add(f)
            ordered.append(f)
    hits = []
    for rel in ordered:
        hits.extend(scan_file(root, rel, denials, allows))
    for h in hits:
        print(h)
    print(f"files {len(ordered)} hits {len(hits)}")
    return 1 if hits else 0


if __name__ == "__main__":
    sys.exit(main())
