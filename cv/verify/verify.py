#!/usr/bin/env python3
"""CV layout checks G1–G11. Writes verify.json; exit 1 on any FAIL."""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

JSONSCHEMA_HINT = (
    "jsonschema is not installed. Install it with: pip install -r contract/check/requirements.txt"
)
try:
    from jsonschema import Draft202012Validator
except ImportError as exc:
    raise SystemExit(JSONSCHEMA_HINT) from exc

MM_TO_PT = 72.0 / 25.4
PAGE_H_PT = 297 * MM_TO_PT
MIN_OW_LINES = 2


def load_json(p: Path):
    return json.loads(p.read_text())


def save_json(p: Path, data):
    p.write_text(json.dumps(data, indent=2) + "\n")


def run(cmd: list[str], *, cwd: Path | None = None) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, check=False)


def font_args(cv_root: Path) -> list[str]:
    """Pin fonts to the vendored cv/fonts so layout probes match on every machine."""
    return ["--font-path", str(cv_root / "fonts"), "--ignore-system-fonts"]


def check_font_warnings(stderr: str) -> None:
    """Raise when typst fell back because a requested font family is missing."""
    for line in stderr.splitlines():
        if "unknown font family" in line:
            raise RuntimeError(f"font not pinned: {line.strip()}")


def typst_extra_inputs(template: str) -> list[str]:
    if template == "compact-modern":
        return ["--input", "tokens=compact-modern/tokens.typ"]
    return []


def typst_query(typ: Path, cv_root: Path, data_rel: str, w: str, template: str = "ledger") -> list[dict]:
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
            *typst_extra_inputs(template),
            *font_args(cv_root),
        ],
        cwd=cv_root.parent,
    )
    if r.returncode != 0:
        raise RuntimeError(f"typst query failed: {r.stderr or r.stdout}")
    check_font_warnings(r.stderr)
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


def _probes_by_id(probes: list[dict], kind: str) -> tuple[dict, list[str]]:
    found: dict = {}
    dupes: list[str] = []
    for p in probes:
        if p.get("kind") != kind:
            continue
        pid = p.get("id")
        if pid in found:
            dupes.append(str(pid))
        found[pid] = p
    return found, dupes


def line_metrics(probes: list[dict]) -> tuple[float, float] | None:
    """Line pitch and one-line box, measured by the template. Typst `leading` is only the gap."""
    for p in probes:
        if p.get("kind") != "layout-bounds":
            continue
        pitch, box = p.get("line-pitch-pt"), p.get("line-box-pt")
        if isinstance(pitch, (int, float)) and isinstance(box, (int, float)) and pitch > 0 and box > 0:
            return float(pitch), float(box)
    return None


def lines_fitting(space: float, pitch: float, box: float) -> int:
    """How many lines fit in `space`: one line is `box` tall, the next starts `pitch` later."""
    dust = 1e-6
    if space + dust < box:
        return 0
    return 1 + int((space - box) / pitch + dust)


def gate_g4(probes: list[dict], bounds: dict) -> dict:
    starts, start_dupes = _probes_by_id(probes, "para-start")
    ends, end_dupes = _probes_by_id(probes, "para-end")
    bad = [f"duplicate para id {pid}" for pid in dict.fromkeys(start_dupes + end_dupes)]
    if bad:
        return {"gate": "G4", "status": "FAIL", "detail": "; ".join(bad)}
    for pid in ends:
        if pid not in starts:
            bad.append(f"missing para-start for {pid}")
    top, bottom = bounds["top"], bounds["bottom"]
    metrics = line_metrics(probes)
    split = False
    for pid, s in starts.items():
        e = ends.get(pid)
        if e is None:
            bad.append(f"missing para-end for {pid}")
            continue
        sp, ep = s["page"], e["page"]
        if sp == ep:
            continue
        split = True
        if ep != sp + 1:
            bad.append(f"{pid}: spans {ep - sp + 1} pages")
            continue
        if metrics is None:
            continue
        pitch, box = metrics
        before = lines_fitting(bottom - s["y-pt"], pitch, box)
        after = lines_fitting(e["y-pt"] - top, pitch, box)
        if before < MIN_OW_LINES:
            bad.append(f"{pid}: {before} line(s) before page break (<{MIN_OW_LINES})")
        if after < MIN_OW_LINES:
            bad.append(f"{pid}: {after} line(s) after page break (<{MIN_OW_LINES})")
    if split and metrics is None:
        bad.append("line pitch missing from layout probes")
    if bad:
        return {"gate": "G4", "status": "FAIL", "detail": "; ".join(bad)}
    return {"gate": "G4", "status": "PASS", "detail": "no orphan/widow splits in probed blocks"}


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
    for g in data["independent"]["groups"]:
        for it in g["items"]:
            for l in it.get("links", []):
                urls.add(l["url"])
    return urls


# A right-aligned date column ("Jan 2020 – Dec 2022", "2010 – 2016", "Dec 2024 – Present") is not a second column.
DATE_TAIL = re.compile(r"\s{2,}\S.{0,40}(\d{4}|Present)\s*$")


def gate_g6(pdf: Path) -> dict:
    r = run(["pdftotext", "-layout", str(pdf), "-"])
    if r.returncode != 0:
        return {"gate": "G6", "status": "FAIL", "detail": r.stderr.strip() or "pdftotext failed"}
    bad = []
    for i, line in enumerate(r.stdout.splitlines(), 1):
        if not line.strip():
            continue
        if DATE_TAIL.search(line):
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
    y, m = s.split("-")
    return f"{months[int(m) - 1]} {y}"


_W_SLUG = re.compile(r"\{\{w_([^}]+)\}\}")


def fill_w(text: str, w: str) -> str:
    """{{w}} becomes the walkthrough. {{w_<slug>}} becomes '{w} ' only when w matches slug."""

    def repl(match: re.Match[str]) -> str:
        if match.group(1).casefold() == w.casefold():
            return f"{w} "
        return ""

    return _W_SLUG.sub(repl, text).replace("{{w}}", w)


def expected_sequence(data: dict, w: str) -> list[str]:
    seq = [
        data["person"]["name"],
        data["person"]["email"],
        "Summary",
        fill_w(data["summary"]["default"], w).split(".")[0][:40],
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
    return [re.sub(r"\s+", " ", s).strip() for s in seq if s]


def norm(s: str) -> str:
    return re.sub(r"\s+", " ", s).strip().lower()


# A phone starts with + or a trunk 0 (optionally in brackets), then digits and separators.
# Grouped counts ("12 345 678 users") start with neither, so they pass.
PHONE_RE = re.compile(r"(?<![\w/.+-])(?:\+|\(?0)[\d\s().-]{5,}\d(?![\w/])")
LEFTOVER_RE = re.compile(r"\{\{|\}\}|\bTODO\b|\blorem\b|\bFIXME\b", re.I)
YEAR_RANGE_RE = re.compile(r"\b(19|20)\d{2}\s*[\u2013-]\s*(19|20)\d{2}\b")


def gate_g9_text(text: str) -> dict:
    """G9: no phone number and no template leftovers in the rendered text (privacy rule KSP-136)."""
    bad = []
    scrub = YEAR_RANGE_RE.sub(" ", text)
    for m in PHONE_RE.finditer(scrub):
        digits = re.sub(r"\D", "", m.group(0))
        # + numbers: 8+ digits; trunk-0 numbers: 9+ (keeps dd.mm.yyyy dates out)
        if len(digits) >= (8 if m.group(0).startswith("+") else 9) and len(digits) <= 15:
            bad.append(f"phone-like {m.group(0).strip()!r}")
    for m in LEFTOVER_RE.finditer(text):
        bad.append(f"leftover {m.group(0)!r}")
    if bad:
        return {"gate": "G9", "status": "FAIL", "detail": "; ".join(bad[:5])}
    return {"gate": "G9", "status": "PASS", "detail": "no phone number or template leftovers"}


def gate_g9(pdf: Path) -> dict:
    r = run(["pdftotext", "-layout", str(pdf), "-"])
    if r.returncode != 0:
        return {"gate": "G9", "status": "FAIL", "detail": r.stderr.strip() or "pdftotext failed"}
    return gate_g9_text(r.stdout)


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



AI_WORD = re.compile(r"\bAI\b")
SI_WORD = re.compile(r"\bSI\b")
PAGE_W_PT = 210 * MM_TO_PT
TOP_FRACTION = 0.25
G11_DPI = 110
G11_MARGIN_MM = 3
G11_WHITE_MIN = 250
G11_GOLDEN_MAX = 0.005


def collect_bullet_ids(data: dict) -> list[str]:
    ids: list[str] = []
    for group in data.get("independent", {}).get("groups", []):
        for item in group.get("items", []):
            if item.get("id"):
                ids.append(str(item["id"]))
    for role in data.get("experience", []):
        for bullet in role.get("bullets", []):
            if bullet.get("id"):
                ids.append(str(bullet["id"]))
    return ids


CLAIM_ROW = re.compile(r"^\|\s*\d+\s*\|\s*([A-Za-z][A-Za-z0-9._-]*)\s*:")


def claimed_ids(claims_text: str) -> set[str]:
    """Ids from the claim column (`| n | id: text | evidence |`), not substrings of the file."""
    found: set[str] = set()
    for line in claims_text.splitlines():
        m = CLAIM_ROW.match(line.strip())
        if m:
            found.add(m.group(1))
    return found


def resolve_claims_path(_cv_root: Path, data_path: Path, explicit: Path | None) -> Path | None:
    if explicit is not None:
        return explicit
    env = os.environ.get("KANITHANJ_CV_CLAIMS")
    if env:
        p = Path(env)
        if p.is_file():
            return p
    for cand in (data_path.parent / "cv-claims.md", data_path.parent / "CLAIMS.md"):
        if cand.is_file():
            return cand
    # No bundled fixture fallback: a CV outside fixtures must bring its own table.
    return None


def gate_g10(data: dict, claims_text: str | None, rendered_text: str, w: str) -> dict:
    if claims_text is None:
        return {
            "gate": "G10",
            "status": "FAIL",
            "detail": (
                "claims file not found: set KANITHANJ_CV_CLAIMS, "
                "or place cv-claims.md or CLAIMS.md next to the CV data"
            ),
        }
    bad = []
    ids = collect_bullet_ids(data)
    table = claimed_ids(claims_text)
    missing = [i for i in ids if i not in table]
    if missing:
        bad.append("unclaimed " + ", ".join(missing[:8]))
    if AI_WORD.search(rendered_text):
        bad.append('banned word "AI"')
    if w == "SI" and not SI_WORD.search(rendered_text):
        bad.append("w=SI but SI does not appear in the extract")
    if bad:
        return {"gate": "G10", "status": "FAIL", "detail": "; ".join(bad)}
    return {"gate": "G10", "status": "PASS", "detail": f"{len(ids)} claimed ids"}


def top_contact_problems(text: str, name: str, email: str) -> list[str]:
    bad = []
    if not name or name not in text:
        bad.append("name missing from page 1 top 25%")
    if not email or email not in text:
        bad.append("email missing from page 1 top 25%")
    return bad


def name_probe_problems(probes: list[dict]) -> list[str]:
    probe = next((p for p in probes if p.get("kind") == "name" and "y-pt" in p), None)
    if probe is None:
        return []
    limit = PAGE_H_PT * TOP_FRACTION
    if probe["y-pt"] > limit + 0.5:
        return [f"name probe y={probe['y-pt']:.1f} below top 25%"]
    return []


def page1_top_text(pdf: Path) -> tuple[str, str | None]:
    r = run(
        [
            "pdftotext",
            "-f",
            "1",
            "-l",
            "1",
            "-layout",
            "-x",
            "0",
            "-y",
            "0",
            "-W",
            str(int(PAGE_W_PT)),
            "-H",
            str(int(PAGE_H_PT * TOP_FRACTION)),
            str(pdf),
            "-",
        ]
    )
    if r.returncode != 0:
        return "", r.stderr.strip() or "pdftotext crop failed"
    return r.stdout, None


def write_ppm(path: Path, width: int, height: int, rgb: bytes) -> None:
    path.write_bytes(f"P6\n{width} {height}\n255\n".encode() + rgb)


def read_ppm(path: Path) -> tuple[int, int, bytes]:
    data = path.read_bytes()
    if not data.startswith(b"P6"):
        raise ValueError(f"{path}: not a binary PPM")
    i = 2

    def skip() -> None:
        nonlocal i
        while True:
            while i < len(data) and data[i] in b" \t\r\n":
                i += 1
            if i < len(data) and data[i] == ord("#"):
                while i < len(data) and data[i] not in b"\n":
                    i += 1
                continue
            return

    def read_int() -> int:
        nonlocal i
        skip()
        start = i
        while i < len(data) and 48 <= data[i] <= 57:
            i += 1
        return int(data[start:i])

    width = read_int()
    height = read_int()
    maxval = read_int()
    if maxval != 255:
        raise ValueError("only 8-bit PPM is supported")
    if i < len(data) and data[i] in b" \t\r\n":
        i += 1
    rgb = data[i : i + width * height * 3]
    if len(rgb) < width * height * 3:
        raise ValueError(f"{path}: truncated PPM")
    return width, height, rgb


def edge_ink_count(width: int, height: int, rgb: bytes, margin_px: int, white_min: int = G11_WHITE_MIN) -> int:
    n = 0
    for y in range(height):
        row = y * width * 3
        for x in range(width):
            if margin_px <= x < width - margin_px and margin_px <= y < height - margin_px:
                continue
            o = row + x * 3
            if rgb[o] < white_min or rgb[o + 1] < white_min or rgb[o + 2] < white_min:
                n += 1
    return n


def pixel_diff_ratio(width: int, height: int, a: bytes, b: bytes, slop: int = 8) -> float:
    if len(a) != len(b) or len(a) != width * height * 3:
        return 1.0
    different = 0
    total = width * height
    for i in range(0, len(a), 3):
        if (
            abs(a[i] - b[i]) > slop
            or abs(a[i + 1] - b[i + 1]) > slop
            or abs(a[i + 2] - b[i + 2]) > slop
        ):
            different += 1
    return different / total if total else 1.0


def golden_ok(ratio: float, limit: float = G11_GOLDEN_MAX) -> bool:
    return ratio <= limit + 1e-12


def render_pdf_ppm(pdf: Path, dest_prefix: Path) -> tuple[list[Path], str | None]:
    r = run(["pdftoppm", "-r", str(G11_DPI), str(pdf), str(dest_prefix)])
    if r.returncode != 0:
        return [], r.stderr.strip() or "pdftoppm failed"
    pages = sorted(dest_prefix.parent.glob(dest_prefix.name + "-*.ppm"))
    if not pages:
        return [], "pdftoppm produced no pages"
    return pages, None


def gate_g11(pdf: Path, data: dict, probes: list[dict], golden_dir: Path | None = None) -> dict:
    bad = []
    person = data.get("person") or {}
    name = person.get("name", "")
    email = person.get("email", "")
    top, err = page1_top_text(pdf)
    if err:
        return {"gate": "G11", "status": "FAIL", "detail": err}
    bad.extend(top_contact_problems(top, name, email))
    bad.extend(name_probe_problems(probes))
    tmp = tempfile.mkdtemp(prefix="kanithanj-g11-")
    try:
        pages, err = render_pdf_ppm(pdf, Path(tmp) / "page")
        if err:
            bad.append(err)
        margin_px = max(1, round(G11_MARGIN_MM * G11_DPI / 25.4))
        rendered: dict[str, tuple[int, int, bytes]] = {}
        for page in pages:
            width, height, rgb = read_ppm(page)
            rendered[page.name] = (width, height, rgb)
            ink = edge_ink_count(width, height, rgb, margin_px)
            if ink:
                bad.append(f"{page.name}: {ink} dark pixel(s) within {G11_MARGIN_MM}mm of the edge")
        if golden_dir is not None and golden_dir.is_dir():
            for name_ppm, (width, height, rgb) in rendered.items():
                gold = golden_dir / name_ppm
                if not gold.is_file():
                    bad.append(f"missing golden {name_ppm}")
                    continue
                gw, gh, grgb = read_ppm(gold)
                ratio = pixel_diff_ratio(width, height, rgb, grgb)
                if gw != width or gh != height or not golden_ok(ratio):
                    bad.append(f"{name_ppm}: golden diff {ratio:.2%} (size {gw}x{gh} vs {width}x{height})")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    if bad:
        return {"gate": "G11", "status": "FAIL", "detail": "; ".join(bad[:6])}
    return {"gate": "G11", "status": "PASS", "detail": "name and email in top 25%; 3mm edges clean"}


def schema_error(err) -> str:
    """JSON path plus the value the schema expected."""
    path = getattr(err, "json_path", None) or "$"
    if err.validator == "required" and err.message.startswith("'") and "' is a required property" in err.message:
        field = err.message.split("'", 2)[1]
        path = f"{path}.{field}" if path != "$" else f"$.{field}"
    return f"schema: {path}: {err.message} (expected {err.validator}: {err.validator_value})"


def validate_schema(schema_path: Path, data_path: Path) -> None:
    schema = load_json(schema_path)
    Draft202012Validator.check_schema(schema)
    data = load_json(data_path)
    v = Draft202012Validator(schema)
    errs = sorted(v.iter_errors(data), key=lambda e: e.path)
    if errs:
        raise SystemExit(schema_error(errs[0]))


def data_rel_for_typ(data_path: Path, cv_root: Path) -> str:
    try:
        return data_path.resolve().relative_to(cv_root.resolve()).as_posix()
    except ValueError:
        raise SystemExit("data file must live under cv/ for typst inputs")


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
    ap.add_argument("--claims", type=Path, help="CLAIMS.md / cv-claims.md used by G10")
    ap.add_argument("--golden-dir", type=Path, help="optional PPM goldens for G11")
    args = ap.parse_args()

    cv_root = args.cv_root.resolve()
    schema = cv_root / "schema" / "cv.schema.json"
    data_path = args.data.resolve()
    validate_schema(schema, data_path)
    if args.validate_schema_only:
        return 0

    typ = args.typ or (cv_root / "templates" / args.template / "main.typ")
    typ = typ.resolve()
    data_rel = data_rel_for_typ(data_path, cv_root)

    if args.layout and args.layout.is_file():
        probes = load_json(args.layout)
    else:
        probes = typst_query(typ, cv_root, data_rel, args.w, args.template)
        layout_out = args.report.parent / "layout-map.json"
        save_json(layout_out, probes)

    bounds = mm_bounds_from_probes(probes)
    results = [
        gate_g1(probes, bounds),
        gate_g2(probes, bounds),
        gate_g3(probes),
        gate_g4(probes, bounds),
    ]
    if args.pdf:
        pdf = args.pdf.resolve()
        data_obj = load_json(data_path)
        claims_path = resolve_claims_path(cv_root, data_path, args.claims)
        claims_text = claims_path.read_text() if claims_path and claims_path.is_file() else None
        extracted = run(["pdftotext", "-layout", str(pdf), "-"])
        rendered = extracted.stdout if extracted.returncode == 0 else ""
        results.extend(
            [
                gate_g5(probes, pdf),
                gate_g6(pdf),
                gate_g7(pdf, data_obj, args.w),
                gate_g8(pdf, data_obj, probes),
                gate_g9(pdf),
                gate_g10(data_obj, claims_text, rendered, args.w),
                gate_g11(pdf, data_obj, probes, args.golden_dir),
            ]
        )
    else:
        for g in ("G5", "G6", "G7", "G8", "G9", "G10", "G11"):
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
