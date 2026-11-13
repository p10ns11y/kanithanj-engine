#!/usr/bin/env python3
"""Fail when tracked text names a private host, an OS home directory, or a Tailscale CGNAT address.

Public aliases allowed in git: laptop-1, laptop-2, mac-mini.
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
HOME_RE = re.compile(r"/(?:home|Users)/([A-Za-z0-9._-]+)")
CGNAT_RE = re.compile(r"\b100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b")


def git_files(root: str) -> list[str]:
    listed = subprocess.run(
        ["git", "ls-files", "-z", "-c", "-o", "--exclude-standard"],
        cwd=root, capture_output=True, check=False,
    )
    if listed.returncode != 0:
        print(listed.stderr.decode() or "git ls-files failed", file=sys.stderr)
        sys.exit(listed.returncode or 1)
    return [p for p in listed.stdout.decode().split("\0") if p]


def scan_text(rel: str, text: str) -> list[str]:
    hits = []
    skip_host = rel in SKIP_HOST_FILES
    for i, line in enumerate(text.splitlines(), 1):
        lower = line.lower()
        if not skip_host:
            for host in PRIVATE_HOSTS:
                if host in lower:
                    hits.append(f"{rel}:{i}: private-host")
        for m in HOME_RE.finditer(line):
            if m.group(1) not in HOME_ALLOW:
                hits.append(f"{rel}:{i}: home-path")
        if CGNAT_RE.search(line):
            hits.append(f"{rel}:{i}: cgnat-ip")
    return hits


def scan_file(root: str, rel: str) -> list[str]:
    full = os.path.join(root, rel)
    if os.path.islink(full):
        return [f"{rel}: symlink"]
    ext = os.path.splitext(rel)[1]
    if ext not in TEXT_EXT and not rel.endswith("Dockerfile"):
        return []
    try:
        data = open(full, "rb").read()
    except OSError:
        return []
    if b"\0" in data:
        return []
    return scan_text(rel, data.decode("utf-8", "replace"))


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("paths", nargs="*")
    p.add_argument("--root", default=ROOT)
    p.add_argument("--all", action="store_true")
    args = p.parse_args(argv)
    root = os.path.abspath(args.root)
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
        hits.extend(scan_file(root, rel))
    for h in hits:
        print(h)
    print(f"files {len(ordered)} hits {len(hits)}")
    return 1 if hits else 0


if __name__ == "__main__":
    sys.exit(main())
