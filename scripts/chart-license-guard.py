#!/usr/bin/env python3
"""Fail if a banned chart skill's output or asset is present.

The free licence of that skill bans product use, so the Opportunity Finder demo must not ship it. This file only names the skill as split parts so the scan
does not match itself.
"""
from __future__ import annotations

import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Split so this scanner is not itself a hit.
NEEDLE = "tiny" + "charts"
HOST = "april-zhu.com/" + NEEDLE
SKIP = {"scripts/chart-license-guard.py"}
TEXT_EXT = {
    ".md", ".mjs", ".js", ".cjs", ".ts", ".tsx", ".rs", ".json", ".jsonl",
    ".yml", ".yaml", ".sh", ".toml", ".txt", ".html", ".css", ".py", ".typ",
    ".svg",
}


def git_files(root: str) -> list[str]:
    listed = subprocess.run(
        ["git", "ls-files", "-z", "-c", "-o", "--exclude-standard"],
        cwd=root, capture_output=True, check=False,
    )
    if listed.returncode != 0:
        print(listed.stderr.decode() or "git ls-files failed", file=sys.stderr)
        sys.exit(listed.returncode or 1)
    return [p for p in listed.stdout.decode().split("\0") if p]


def main(argv: list[str] | None = None) -> int:
    root = ROOT
    if argv and argv[:2] == ["--root", argv[1] if len(argv) > 1 else ""]:
        pass
    args = sys.argv[1:] if argv is None else argv
    if args[:1] == ["--root"]:
        root = os.path.abspath(args[1])
    hits = []
    files = git_files(root)
    for rel in files:
        if rel in SKIP:
            continue
        base = os.path.basename(rel).lower()
        if NEEDLE in base or base.endswith(".skill") and "tiny" in base:
            hits.append(f"{rel}: filename")
            continue
        ext = os.path.splitext(rel)[1]
        if ext not in TEXT_EXT:
            continue
        full = os.path.join(root, rel)
        try:
            text = open(full, "rb").read()
        except OSError:
            continue
        if b"\0" in text:
            continue
        lower = text.decode("utf-8", "replace").lower()
        if NEEDLE in lower or HOST in lower:
            hits.append(f"{rel}: asset-or-output")
    for h in hits:
        print(h)
    print(f"files {len(files)} hits {len(hits)}")
    if hits:
        print("the demo must not ship that skill's output or assets", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
