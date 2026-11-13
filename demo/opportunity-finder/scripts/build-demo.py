#!/usr/bin/env python3
"""Build the offline Opportunity Finder page: local fonts, Minicharts engine, no network."""
from __future__ import annotations

import colorsys
import html as H
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
VENDOR = ROOT / "vendor" / "minicharts"
SAT, LIFT = 0.8, 0.08
PIGMENTS = [(13, 0.56), (40, 0.74), (86, 0.34), (150, 0.28), (208, 0.3), (345, 0.42)]


def soften(m):
    r, g, b = (int(m.group(0)[i : i + 2], 16) / 255 for i in (1, 3, 5))
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    if l > 0.3:
        l += (0.8 - l) * LIFT
    if 0.2 < l < 0.58:
        l += (0.62 - l) * 0.42
    if s > 0.04:
        d, cap = min(PIGMENTS, key=lambda a: min(abs(a[0] - h * 360), 360 - abs(a[0] - h * 360)))
        e = (d - h * 360 + 180) % 360 - 180
        h = ((h * 360 + e * 0.6) % 360) / 360
        s = min(cap, s * SAT)
    return "#" + "".join(f"{round(v * 255):02x}" for v in colorsys.hls_to_rgb(h, l, s))


def soft(js: str) -> str:
    return re.sub(r"#[0-9a-fA-F]{6}\b", soften, js)


def short_title(title: str) -> str:
    t = title.replace("Software Engineer, ", "").replace("Software Engineer ", "")
    t = t.replace("Engineer", "Eng.")
    return t


def chart_js(rows: list[dict]) -> str:
    data = []
    colors = {
        "strong": "#a0cab4",
        "mid": "#e2b34d",
        "weak": "#de9a89",
        "off-role": "#c7cbcd",
    }
    for r in rows:
        data.append(
            {
                "id": r["id"],
                "title": r["title"],
                "short": short_title(r["title"]),
                "firm": r["firm"],
                "score": r["score"],
                "band": r.get("band") or "",
                "color": colors.get(r.get("band") or "", "#e3c999"),
                "why": r["why"],
                "gaps": r["gaps"],
            }
        )
    payload = json.dumps(data, ensure_ascii=True)
    return f"""
const ROLES = {payload};
card({{
  id: 'become',
  name: 'What you can become',
  of: 'fixture profile, text_fit scores, to scale',
  note: 'Each trail post is a role. Height is the text_fit score, drawn to scale from 0 to 100. This is a fixture profile, not a real person. Touch a post to read its score.',
  draw() {{
    const D = ROLES, Y0 = 328, k = 2.55, x = i => 46 + i * 53, Y = v => Y0 - v * k;
    /* a hillside path, with 0 and 100 marked on the slope */
    PT('the path along the hillside, marked 0 to 100', () => {{
      const hill = [[8, 86], [40, 70], [120, 78], [260, 60], [400, 74], [512, 68], [512, Y0], [8, Y0]];
      wash(hill, '#d5e0c6', {{dx: 0, dy: 0}});
      lid([[8, 86], [40, 70], [120, 78], [260, 60], [400, 74], [512, 68]], 1.05);
      const ground = [[8, Y0], [512, Y0], [512, 408], [8, 408]];
      wash(ground, '#c9b896', {{dx: 0, dy: 0}});
      lid([[8, Y0], [512, Y0]], 1.1);
      rule([[[20, Y0 + 14], [500, Y0 + 14]], [[40, Y0 + 26], [470, Y0 + 26]]], '#b39a74', 0.7, 0.8);
      [0, 25, 50, 75, 100].forEach(v => {{
        hair([28, Y(v)], [508, Y(v)]);
        TX(24, Y(v) + 5, v, {{anchor: 'end', size: 13, col: LN}});
      }});
      TX(26, 54, 'text_fit', {{size: 14, col: LN}});
    }});
    D.forEach((r, i) => {{
      const cx = x(i), top = Y(r.score), gaps = r.gaps.length ? r.gaps.join('; ') : 'no main gaps';
      const note = r.title + ' at ' + r.firm + '. Score ' + r.score + ' (' + (r.band || 'unbanded') + '). ' + gaps + '.';
      PT(note, () => {{
        const post = [[cx - 4, Y0 + 4], [cx + 4, Y0 + 4], [cx + 3.2, top + 10], [cx - 3.2, top + 10]];
        wash(post, '#c1a373', {{dx: 0, dy: 0}});
        lid(post, 1.05);
        const board = rrect(cx - 22, top - 16, 44, 28, 4);
        wash(board, r.color, {{dx: 0, dy: 0}});
        lid(board, 1.1);
        TXC(cx, top - 2, String(r.score), {{size: 15, cap: true}});
        const base = rrect(cx - 8, Y0 + 2, 16, 8, 2);
        wash(base, '#a78a5c', {{dx: 0, dy: 0}});
        lid(base, 0.9);
        TX(cx, Y0 + 28, r.short, {{anchor: 'middle', size: 11, rot: -38, col: LN}});
      }}, {{lift: [0, -6]}});
    }});
  }}
}});
CARDS.forEach(c => c.sec = 'chart');
"""


def shortlist_html(report: dict) -> str:
    rows = []
    for i, r in enumerate(report["rows"], 1):
        score = "?" if r["score"] is None else str(int(r["score"]))
        gaps = "none" if not r["gaps"] else "; ".join(H.escape(g) for g in r["gaps"])
        band = H.escape(r.get("band") or "")
        rows.append(
            "<tr>"
            f"<td>{i}</td>"
            f"<td>{H.escape(r['title'])}<br><span class='firm'>{H.escape(r['firm'])}</span></td>"
            f"<td>{band}</td>"
            f"<td class='score'>{score}</td>"
            f"<td>{H.escape(r['why'])}</td>"
            f"<td>{gaps}</td>"
            "</tr>"
        )
    return f"""
<section id="shortlist">
  <div class="parthead">
    <h2>Ranked shortlist</h2>
    <p>fixture profile in, text_fit out — no account, no auto-submit</p>
  </div>
  <div class="tablewrap">
    <table>
      <thead><tr><th>#</th><th>Role</th><th>Band</th><th>Score</th><th>Why</th><th>Main gaps</th></tr></thead>
      <tbody>
        {''.join(rows)}
      </tbody>
    </table>
  </div>
</section>
"""


def main() -> int:
    report = json.loads((ROOT / "shortlist.json").read_text(encoding="utf-8"))
    user = soft(chart_js(report["rows"]))
    js = (
        "const LIT = {}, ALT = {};\n"
        + (VENDOR / "engine.js").read_text(encoding="utf-8")
        + "\n"
        + user
        + "\n"
        + (VENDOR / "run.js").read_text(encoding="utf-8")
    )
    extra_css = """
#shortlist .tablewrap{overflow:auto;border:1px solid var(--ink);border-radius:3px;background:var(--paper)}
#shortlist table{width:100%;border-collapse:collapse;font-size:14.5px}
#shortlist th,#shortlist td{padding:8px 10px;text-align:left;vertical-align:top;border-bottom:1px solid var(--shade)}
#shortlist th{font:500 13px/1.2 var(--sans);letter-spacing:.02em}
#shortlist .score{font:600 18px/1 var(--serif);white-space:nowrap}
#shortlist .firm{color:var(--soft)}
.notice{font:400 16px/1.35 var(--hand);color:var(--red);margin:0}
"""
    page = (VENDOR / "page.html").read_text(encoding="utf-8")
    page = page.replace(
        '<link rel="preconnect" href="https://fonts.googleapis.com">\n'
        '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n'
        '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600&family=Gaegu:wght@400;700&family=Young+Serif&display=swap">',
        '<link rel="stylesheet" href="fonts/fonts.css">',
    )
    if "fonts.googleapis.com" in page or "fonts.gstatic.com" in page:
        raise SystemExit("build left a Google Fonts link in the page")
    page = page.replace("</style>", extra_css + "</style>")
    title = "Opportunity Finder"
    sub = (
        '<h2>What you can become from a fixture profile</h2>'
        '<p class="notice">Invented persona, bundled roles, offline. No account. This page never submits an application. Live job boards are optional and labelled, and are not used here.</p>'
    )
    foot = (
        "Scores are text_fit on the frozen K3 fixture set (eval/ranking-quality). "
        "The chart uses those same numbers, to scale. Profile is a fixture, not a real CV. "
        "Young Serif, Gaegu and DM Sans are bundled under the SIL Open Font License. "
        "Minicharts is used under the MIT licence (April Zhu, 2026); see vendor/minicharts/LICENSE and NOTICE.md. "
        "Only the Minicharts engine is vendored for the chart."
    )
    page = (
        page.replace("@@TITLE@@", H.escape(title))
        .replace("@@SUB@@", sub)
        .replace("@@FOOT@@", H.escape(foot))
        .replace("@@JS@@", js)
        .replace(
            '<section data-s="chart"><div class="grid"></div></section>',
            '<section data-s="chart"><div class="parthead"><h2>What you can become</h2><p>trail posts sized by text_fit, drawn with Minicharts</p></div><div class="grid"></div></section>'
            + shortlist_html(report),
        )
    )
    out = ROOT / "index.html"
    out.write_text("<!doctype html>\n" + page, encoding="utf-8")
    print("wrote", out, out.stat().st_size, "bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
