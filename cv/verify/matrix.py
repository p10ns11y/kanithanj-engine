#!/usr/bin/env python3
"""Apply city/role showcase rows to the example persona and build each CV."""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlparse

REPO = Path(__file__).resolve().parents[2]
DEFAULT_ROWS = REPO / "cv/fixtures/matrix/rows.json"


def load_json(path: Path):
    return json.loads(path.read_text())


def apply_row(base: dict, row: dict) -> dict:
    data = json.loads(json.dumps(base))
    person = row.get("person") or {}
    data.setdefault("person", {}).update(person)
    if "summary" in row:
        data.setdefault("summary", {})["default"] = row["summary"]
    return data


def collect_urls(data: dict) -> list[str]:
    urls = []
    for link in data.get("person", {}).get("links", []):
        if link.get("url"):
            urls.append(link["url"])
    for group in data.get("independent", {}).get("groups", []):
        for item in group.get("items", []):
            for link in item.get("links", []):
                if link.get("url"):
                    urls.append(link["url"])
    return urls


def privacy_problems(data: dict) -> list[str]:
    """Reject anything that is not the example persona on example.com."""
    bad = []
    person = data.get("person") or {}
    if "phone" in person:
        bad.append("person.phone present")
    name = person.get("name", "")
    if name != "Alex Example":
        bad.append("persona must be Alex Example")
    email = person.get("email", "")
    if email and not email.endswith("@example.com"):
        bad.append("email must use example.com")
    for url in collect_urls(data):
        host = (urlparse(url).hostname or "").lower()
        if host != "example.com" and not host.endswith(".example.com"):
            bad.append(f"url is not example.com: {url}")
    blob = json.dumps(data)
    if "/home/" in blob or "/Users/" in blob:
        bad.append("home path in data")
    return bad


def kanithanj_cmd() -> list[str]:
    env = os.environ.get("KANITHANJ_BIN")
    if env:
        return [env]
    return ["cargo", "run", "-q", "-p", "kanithanj-cli", "--"]


def materialize(repo: Path, rows_path: Path, dest: Path) -> list[dict]:
    spec = load_json(rows_path)
    base = load_json(repo / spec["base"])
    dest.mkdir(parents=True, exist_ok=True)
    written = []
    for row in spec["rows"]:
        data = apply_row(base, row)
        problems = privacy_problems(data)
        if problems:
            raise SystemExit(f"{row['id']}: {'; '.join(problems)}")
        out = dest / f"{row['id']}.json"
        out.write_text(json.dumps(data, indent=2) + "\n")
        written.append({"row": row, "data": out, "spec": spec})
    claims_src = repo / "cv/fixtures/cv-claims.md"
    if claims_src.is_file():
        dest.joinpath("cv-claims.md").write_text(claims_src.read_text())
    return written


def run_demo(repo: Path, rows_path: Path, out: Path) -> int:
    out.mkdir(parents=True, exist_ok=True)
    work = out / "data"
    items = materialize(repo, rows_path, work)
    cmd = kanithanj_cmd()
    template = items[0]["spec"].get("template", "ledger")
    w = items[0]["spec"].get("w", "SI")
    env = os.environ.copy()
    env.setdefault("KANITHANJ_CV_CLAIMS", str(repo / "cv/fixtures/cv-claims.md"))
    print(f"{'City':<12} {'Role':<48} {'Pages':<6} Checks")
    print("-" * 88)
    failed = 0
    for item in items:
        row = item["row"]
        pdf = out / f"{row['id']}.pdf"
        report = out / f"{row['id']}.verify.json"
        build = subprocess.run(
            cmd + ["cv", "build", "--data", str(item["data"]), "--template", template, "--output", str(pdf), "--w", w],
            cwd=repo,
            capture_output=True,
            text=True,
            env=env,
        )
        if build.returncode != 0:
            failed += 1
            err = (build.stderr or build.stdout).strip().splitlines()
            print(f"{row['city']:<12} {row['role']:<48} {'FAIL':<6} build: {err[-1] if err else 'error'}")
            continue
        built_report = pdf.parent / "verify.json"
        if built_report.is_file():
            report.write_text(built_report.read_text())
        checks = json.loads(report.read_text())["checks"] if report.is_file() else []
        bad = [c["gate"] for c in checks if c["status"] != "PASS"]
        pages = next((c["detail"] for c in checks if c["gate"] == "G5"), "?")
        status = "PASS" if not bad else "FAIL " + ",".join(bad)
        if bad:
            failed += 1
        print(f"{row['city']:<12} {row['role']:<48} {pages:<6} {status}")
        subprocess.run(
            ["pdftoppm", "-png", "-r", "110", "-f", "1", "-l", "1", str(pdf), str(out / f"{row['id']}-p")],
            check=False,
        )
    print()
    print(f"PDFs and page-1 PNGs: {out}")
    print("Each row uses the Alex Example persona with a public role title and city line.")
    return 1 if failed else 0


def main() -> int:
    ap = argparse.ArgumentParser(description="Build the example city/role CV matrix")
    ap.add_argument("cmd", choices=["demo", "materialize"])
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--rows", type=Path, default=DEFAULT_ROWS)
    ap.add_argument("--repo", type=Path, default=REPO)
    args = ap.parse_args()
    if args.cmd == "materialize":
        materialize(args.repo, args.rows, args.out)
        return 0
    return run_demo(args.repo, args.rows, args.out)


if __name__ == "__main__":
    sys.exit(main())
