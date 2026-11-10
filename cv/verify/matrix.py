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
REQUIRED_GATES = tuple(f"G{i}" for i in range(1, 12))
DEFAULT_TEMPLATES = ("ledger", "editorial", "compact-modern")


def load_json(path: Path):
    return json.loads(path.read_text())


def templates_for(spec: dict) -> list[str]:
    listed = spec.get("templates")
    if isinstance(listed, list) and listed:
        return [str(t) for t in listed]
    return [str(spec.get("template", "ledger"))]


def matrix_row_id(row_id: str, template: str) -> str:
    return f"{row_id}--{template}"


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


def fixtures_root(repo: Path) -> Path:
    return (repo / "cv/fixtures").resolve()


def require_under(path: Path, root: Path, label: str) -> Path:
    resolved = path.expanduser().resolve()
    root = root.resolve()
    if not resolved.is_relative_to(root):
        raise SystemExit(f"{label} is not a fixture path: {resolved}")
    return resolved


def require_fixture_file(path: Path, root: Path, label: str) -> Path:
    resolved = require_under(path, root, label)
    if not resolved.is_file():
        raise SystemExit(f"{label} is missing: {resolved}")
    return resolved


def assert_fixture_sources(repo: Path, rows_path: Path) -> dict:
    """Refuse any claims or profile path that is not under cv/fixtures/."""
    fixtures = fixtures_root(repo)
    rows = require_fixture_file(rows_path, fixtures, "matrix rows")
    spec = load_json(rows)
    base = Path(spec["base"])
    if not base.is_absolute():
        base = repo / base
    require_fixture_file(base, fixtures, "profile")
    claims_env = os.environ.get("KANITHANJ_CV_CLAIMS")
    if claims_env:
        require_fixture_file(Path(claims_env), fixtures, "claims")
    else:
        require_fixture_file(repo / "cv/fixtures/cv-claims.md", fixtures, "claims")
    cv_data = os.environ.get("CV_DATA")
    if cv_data:
        require_fixture_file(Path(cv_data), fixtures, "profile")
    return spec


def require_all_gates(report: Path, row_id: str) -> list[str]:
    if not report.is_file():
        return [f"{row_id}: verify report missing"]
    checks = json.loads(report.read_text()).get("checks") or []
    by_gate = {c.get("gate"): c for c in checks}
    bad = []
    for g in REQUIRED_GATES:
        c = by_gate.get(g)
        if c is None:
            bad.append(f"{g} missing")
        elif c.get("status") != "PASS":
            bad.append(f"{g} {c.get('status')}")
    return bad


def kanithanj_cmd() -> list[str]:
    env = os.environ.get("KANITHANJ_BIN")
    if env:
        return [env]
    return ["cargo", "run", "-q", "-p", "kanithanj-cli", "--"]


def materialize(repo: Path, rows_path: Path, dest: Path) -> list[dict]:
    spec = assert_fixture_sources(repo, rows_path)
    base_path = Path(spec["base"])
    if not base_path.is_absolute():
        base_path = repo / base_path
    base = load_json(base_path)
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
    templates = templates_for(items[0]["spec"])
    w = items[0]["spec"].get("w", "SI")
    env = os.environ.copy()
    env.setdefault("KANITHANJ_CV_CLAIMS", str(repo / "cv/fixtures/cv-claims.md"))
    print(f"{'Template':<14} {'City':<12} {'Role':<40} {'Pages':<6} Checks")
    print("-" * 98)
    failed = 0
    for template in templates:
        for item in items:
            row = item["row"]
            matrix_id = matrix_row_id(row["id"], template)
            pdf = out / f"{matrix_id}.pdf"
            report = out / f"{matrix_id}.verify.json"
            build = subprocess.run(
                cmd
                + [
                    "cv",
                    "build",
                    "--data",
                    str(item["data"]),
                    "--template",
                    template,
                    "--output",
                    str(pdf),
                    "--w",
                    w,
                ],
                cwd=repo,
                capture_output=True,
                text=True,
                env=env,
            )
            if build.returncode != 0:
                failed += 1
                err = (build.stderr or build.stdout).strip().splitlines()
                print(
                    f"{template:<14} {row['city']:<12} {row['role']:<40} {'FAIL':<6} "
                    f"build: {err[-1] if err else 'error'}"
                )
                continue
            built_report = pdf.parent / "verify.json"
            if built_report.is_file():
                report.write_text(built_report.read_text())
            gate_problems = require_all_gates(report, matrix_id)
            pages = "?"
            if report.is_file():
                checks = json.loads(report.read_text())["checks"]
                pages = next((c["detail"] for c in checks if c["gate"] == "G5"), "?")
            status = "PASS" if not gate_problems else "FAIL " + ",".join(gate_problems)
            if gate_problems:
                failed += 1
            print(f"{template:<14} {row['city']:<12} {row['role']:<40} {pages:<6} {status}")
            subprocess.run(
                ["pdftoppm", "-png", "-r", "110", "-f", "1", "-l", "1", str(pdf), str(out / f"{matrix_id}-p")],
                check=False,
            )
    print()
    print(f"PDFs and page-1 PNGs: {out}")
    print(f"Templates: {', '.join(templates)}. Alex Example persona, public role titles.")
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
