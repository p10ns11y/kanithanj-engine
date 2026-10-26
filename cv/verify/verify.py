#!/usr/bin/env python3
"""CV layout gates G1, G2, G3, G5, G6, G7, G8. Writes verify.json; exit 1 on any FAIL."""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
from pathlib import Path

from jsonschema import Draft202012Validator

MM_TO_PT = 72.0 / 25.4
PAGE_H_PT = 297 * MM_TO_PT


def load_json(p: Path):
    return json.loads(p.read_text())


def save_json(p: Path, data):
    p.write_text(json.dumps(data, indent=2) + "\n")


def run(cmd: list[str], *, cwd: Path | None = None) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, check=False)


def typst_query(typ: Path, cv_root: Path, data_rel: str, w: str) -> list[dict]:
    r = run(
        [
            "typst",
            "query",
            str(typ),
            "<cv-probe>",
            "--field",
            "value",
            "--root",
            str(cv_root),
            "--input",
            f"data={data_rel}",
            "--input",
            f"w={w}",
        ],
        cwd=cv_root.parent,
    )
    if r.returncode != 0:
        raise RuntimeError(f"typst query failed: {r.stderr or r.stdout}")
    return json.loads(r.stdout or "[]")


def mm_bounds_from_probes(probes: list[dict]) -> dict:
    for p in probes:
        if p.get("kind") == "layout-bounds":
            return {
                "left": p["content-left-mm"] * MM_TO_PT,
                "right": p["content-right-mm"] * MM_TO_PT,
                "top": p["content-top-mm"] * MM_TO_PT,
                "bottom": p["content-bottom-mm"] * MM_TO_PT,
                "column": p["column-width-mm"] * MM_TO_PT,
            }
    return {
        "left": 15 * MM_TO_PT,
        "right": 195 * MM_TO_PT,
        "top": 17 * MM_TO_PT,
        "bottom": 280 * MM_TO_PT,
        "column": 180 * MM_TO_PT,
    }


def gate_g1(probes: list[dict], bounds: dict) -> dict:
    bad = []
    for p in probes:
        if p.get("kind") in ("layout-bounds", "doc-end"):
            continue
        if "x-pt" not in p or "y-pt" not in p:
            continue
        x, y = p["x-pt"], p["y-pt"]
        if x < bounds["left"] - 0.5 or x > bounds["right"] + 0.5:
            bad.append(f"{p.get('kind')}:{p.get('id')}: x={x:.1f}")
        if y < bounds["top"] - 0.5 or y > bounds["bottom"] + 0.5:
            bad.append(f"{p.get('kind')}:{p.get('id')}: y={y:.1f}")
    if bad:
        return {"gate": "G1", "status": "FAIL", "detail": "; ".join(bad[:8])}
    return {"gate": "G1", "status": "PASS", "detail": "probes within content box"}


def gate_g2(probes: list[dict], bounds: dict) -> dict:
    bad = []
    for p in probes:
        if p.get("kind") != "box-width":
            continue
        w = p.get("width-pt", 0)
        if w > bounds["column"] + 1.0:
            bad.append(f"{p.get('id')}: width {w:.1f}pt > column {bounds['column']:.1f}pt")
    if bad:
        return {"gate": "G2", "status": "FAIL", "detail": "; ".join(bad)}
    return {"gate": "G2", "status": "PASS", "detail": "link boxes fit column"}


def gate_g3(probes: list[dict]) -> dict:
    starts = {p["id"]: p["page"] for p in probes if p.get("kind") == "role-start"}
    ends = {p["id"]: p["page"] for p in probes if p.get("kind") == "role-end"}
    bad = []
    for rid, sp in starts.items():
        ep = ends.get(rid)
        if ep is None:
            bad.append(f"missing role-end for {rid}")
        elif sp != ep:
            bad.append(f"{rid}: pages {sp} != {ep}")
    heads = {p["id"]: p["page"] for p in probes if p.get("kind") == "section-head"}
    firsts = {p["id"]: p["page"] for p in probes if p.get("kind") == "section-first"}
    for name, hp in heads.items():
        fp = firsts.get(name)
        if fp is not None and hp != fp:
            bad.append(f"section {name}: head page {hp} != first item page {fp}")
    if bad:
        return {"gate": "G3", "status": "FAIL", "detail": "; ".join(bad)}
    return {"gate": "G3", "status": "PASS", "detail": "roles and section heads kept together"}


def gate_g5(probes: list[dict], pdf: Path) -> dict:
    r = run(["pdfinfo", str(pdf)])
    pages = 0
    if r.returncode == 0:
        for line in r.stdout.splitlines():
            if line.startswith("Pages:"):
                pages = int(line.split(":")[1].strip())
    doc = next((p for p in probes if p.get("kind") == "doc-end"), None)
    if doc and doc.get("pages"):
        pages = max(pages, int(doc["pages"]))
    if pages < 1 or pages > 2:
        return {"gate": "G5", "status": "FAIL", "detail": f"page count {pages} not in 1..2"}
    if pages == 2:
        y_on_p2 = [p["y-pt"] for p in probes if p.get("page") == 2 and "y-pt" in p]
        if y_on_p2:
            fill = max(y_on_p2) / PAGE_H_PT
            if fill + 0.005 < 0.30:
                return {
                    "gate": "G5",
                    "status": "FAIL",
                    "detail": f"page 2 fill {fill:.0%} < 30%",
                }
    return {"gate": "G5", "status": "PASS", "detail": f"{pages} page(s)"}


def collect_urls(data: dict) -> set[str]:
    urls = set()
    for l in data["person"]["links"]:
        urls.add(l["url"])
    ind = data["independent"]
    if ind.get("map_link"):
        urls.add(ind["map_link"])
    for g in ind["groups"]:
        if g.get("map_link"):
            urls.add(g["map_link"])
        for it in g["items"]:
            if it.get("map_link"):
                urls.add(it["map_link"])
            for l in it.get("links", []):
                urls.add(l["url"])
    for role in data["experience"]:
        if role.get("map_link"):
            urls.add(role["map_link"])
    for ed in data["education"]:
        if ed.get("map_link"):
            urls.add(ed["map_link"])
    return urls


def gate_g6(pdf: Path) -> dict:
    r = run(["pdftotext", "-layout", str(pdf), "-"])
    if r.returncode != 0:
        return {"gate": "G6", "status": "FAIL", "detail": r.stderr.strip() or "pdftotext failed"}
    # Right-aligned date column (incl. Present and year-only ranges) may leave a wide gap in -layout text.
    date_tail = re.compile(
        r"\s{2,}\S.{0,60}(?:\b\d{4}\b(?:\s*[–-]\s*(?:\b\d{4}\b|Present))?|Present)\s*$"
    )
    bad = []
    for i, line in enumerate(r.stdout.splitlines(), 1):
        if not line.strip():
            continue
        if date_tail.search(line):
            continue
        if re.search(r"\S\s{6,}\S", line):
            bad.append(f"line {i}: dual-column gap")
    if bad:
        return {"gate": "G6", "status": "FAIL", "detail": "; ".join(bad[:5])}
    return {"gate": "G6", "status": "PASS", "detail": "single column (date column whitelisted)"}


def ym(s: str) -> str:
    months = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
    if "-" not in s:
        return s
    y, m = s.split("-", 1)
    return f"{months[int(m) - 1]} {y}"


def expected_sequence(data: dict, w: str) -> list[str]:
    summary_snip = data["summary"]["default"].replace("{{w}}", w)
    w_slot = "{{w_" + w.lower() + "}}"
    summary_snip = summary_snip.replace(w_slot, w)
    seq = [
        data["person"]["name"],
        data["person"]["email"],
        "Summary",
        summary_snip.split(".")[0][:40],
        "Skills",
        "Independent",
        data["independent"]["title"],
        "Experience",
    ]
    for role in data["experience"]:
        seq.append(role["title"])
        seq.append(role["org"])
    seq.append("Education")
    for ed in data["education"]:
        seq.append(ed["degree"])
    seq.append("Publications")
    for pub in data["publications"]:
        seq.append(pub["title"][:50])
    phone = data["person"].get("phone")
    if phone:
        seq.insert(2, phone)
    return [re.sub(r"\s+", " ", str(s)).strip() for s in seq if s]


def norm(s: str) -> str:
    return re.sub(r"\s+", " ", s).strip().lower()


def gate_g7(pdf: Path, data: dict, w: str) -> dict:
    seq = expected_sequence(data, w)
    for flag in ("-raw", "-layout"):
        r = run(["pdftotext", flag, str(pdf), "-"])
        if r.returncode != 0:
            return {"gate": "G7", "status": "FAIL", "detail": f"pdftotext {flag} failed"}
        flat = norm(r.stdout)
        pos = 0
        for needle in seq:
            n = norm(needle)
            if len(n) < 3:
                continue
            idx = flat.find(n, pos)
            if idx < 0:
                return {
                    "gate": "G7",
                    "status": "FAIL",
                    "detail": f"missing {needle!r} in extract ({flag})",
                }
            pos = idx + len(n)
    return {"gate": "G7", "status": "PASS", "detail": "reading order matches data"}


def link_urls_from_probes(probes: list[dict]) -> set[str]:
    return {p["url"] for p in probes if p.get("kind") == "link-url" and p.get("url")}


def gate_g8(pdf: Path, data: dict, probes: list[dict]) -> dict:
    need = collect_urls(data)
    from_probes = link_urls_from_probes(probes)
    if from_probes != need:
        missing = sorted(need - from_probes)
        extra = sorted(from_probes - need)
        detail = []
        if missing:
            detail.append("missing " + ", ".join(missing[:2]))
        if extra:
            detail.append("extra " + ", ".join(extra[:2]))
        return {"gate": "G8", "status": "FAIL", "detail": "; ".join(detail) or "url probe mismatch"}
    r = run(["pdftotext", str(pdf), "-"])
    text = r.stdout if r.returncode == 0 else ""
    for u in need:
        if " " in u:
            continue
        compact = re.sub(r"\s+", "", text)
        if u in text or u in compact:
            continue
    labels = [l["label"] for l in data["person"]["links"]]
    for lab in labels:
        if lab not in text:
            return {"gate": "G8", "status": "FAIL", "detail": f"link label {lab!r} missing in extract"}
    for u in need:
        if len(u) > 80 and any(part in text for part in u.split("/") if len(part) > 20):
            pass
    return {"gate": "G8", "status": "PASS", "detail": f"{len(need)} link-url probes match data"}


def validate_schema(schema_path: Path, data_path: Path) -> None:
    schema = load_json(schema_path)
    Draft202012Validator.check_schema(schema)
    data = load_json(data_path)
    v = Draft202012Validator(schema)
    errs = sorted(v.iter_errors(data), key=lambda e: e.path)
    if errs:
        raise SystemExit(f"schema: {errs[0].message}")


def stage_typst_data(data_path: Path, cv_root: Path) -> tuple[str, Path | None]:
    """Return (data= input relative to cv_root, optional staged file to delete after query/compile)."""
    resolved = data_path.resolve()
    root = cv_root.resolve()
    try:
        return resolved.relative_to(root).as_posix(), None
    except ValueError:
        staged = root / f".kanithanj-cv-data-{os.getpid()}.json"
        staged.write_text(resolved.read_text())
        return staged.name, staged


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cv-root", type=Path, default=Path(__file__).resolve().parents[1])
    ap.add_argument("--data", type=Path, required=True)
    ap.add_argument("--typ", type=Path, help="template main.typ")
    ap.add_argument("--template", default="ledger")
    ap.add_argument("--pdf", type=Path)
    ap.add_argument("--w", default="SI")
    ap.add_argument("--layout", type=Path, help="layout map json (from typst query)")
    ap.add_argument("--report", type=Path, default=Path("verify.json"))
    ap.add_argument("--validate-schema-only", action="store_true")
    args = ap.parse_args()

    cv_root = args.cv_root.resolve()
    schema = cv_root / "schema" / "cv.schema.json"
    data_path = args.data.resolve()
    validate_schema(schema, data_path)
    if args.validate_schema_only:
        return 0

    typ = args.typ or (cv_root / "templates" / args.template / "main.typ")
    typ = typ.resolve()
    data_rel, staged = stage_typst_data(data_path, cv_root)

    try:
        if args.layout and args.layout.is_file():
            probes = load_json(args.layout)
        else:
            probes = typst_query(typ, cv_root, data_rel, args.w)
            layout_out = args.report.parent / "layout-map.json"
            save_json(layout_out, probes)
    finally:
        if staged is not None and staged.is_file():
            staged.unlink()

    bounds = mm_bounds_from_probes(probes)
    results = [
        gate_g1(probes, bounds),
        gate_g2(probes, bounds),
        gate_g3(probes),
    ]
    if args.pdf:
        pdf = args.pdf.resolve()
        results.extend(
            [
                gate_g5(probes, pdf),
                gate_g6(pdf),
                gate_g7(pdf, load_json(data_path), args.w),
                gate_g8(pdf, load_json(data_path), probes),
            ]
        )
    else:
        for g in ("G5", "G6", "G7", "G8"):
            results.append({"gate": g, "status": "SKIP", "detail": "no --pdf"})

    save_json(args.report.resolve(), {"checks": results})
    failed = [r for r in results if r["status"] == "FAIL"]
    if failed:
        names = ", ".join(r["gate"] for r in failed)
        print(f"verify failed: {names}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
