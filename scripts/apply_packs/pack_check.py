#!/usr/bin/env python3
"""Flag pack lines whose start date contradicts the standing answers.

    pack_check.py [--standing FILE] [--tracker FILE] [--ledger FILE]
                   [--skip-already-applied] PACK.md [...]

The already-applied gate runs first (TRACKER.md + ledger). A non-zero
exit blocks the pack. Use --skip-already-applied only in start-date tests.

start_date may be a concrete date ("early January 2027") or free text with
no date at all ("Available now; can start within two weeks of an offer",
"by agreement"). A pack line fails only when it names a concrete date next
to a start word and that date is not part of the standing value. Paraphrases
of a free-text value pass.
"""
import argparse, os, re, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import standing  # noqa: E402

FULL = r"January|February|March|April|May|June|July|August|September|October|November|December"
ABBR = r"Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec"
DATE = re.compile(
    rf"(?:\b(?:early|mid|late|end of|beginning of)[- ]+)?"
    rf"(?:\b\d{{1,2}}(?:st|nd|rd|th)?\s+)?\b(?:{FULL}|(?:{ABBR})\.?)(?![a-z])(?:\s+\d{{1,2}}(?:st|nd|rd|th)?\b)?(?:,?\s+\d{{4}}\b)?"
    r"|\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}/\d{1,2}/\d{4}\b|\bQ[1-4]\s+\d{4}\b|\b(?:after\s+)?christmas\b|\bnew year\b",
    re.I,
)
# Present or future only: "I started at X in January 2017" is history, not a start date.
START = re.compile(r"\b(?:start|starts|starting|join|joining|available|availability|notice|begin|commence|commencing)\b", re.I)
WINDOW = 80


def norm(s):
    return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()


def dates(text):
    out = []
    for m in DATE.finditer(text):
        t = m.group(0)
        if t.strip().lower() == "may":  # "I may start" is not a date
            continue
        out.append(norm(t))
    return out


def value_text(v):
    if isinstance(v, str):
        return v
    if isinstance(v, dict):
        return " ".join(value_text(x) for x in v.values())
    if isinstance(v, list):
        return " ".join(value_text(x) for x in v)
    return str(v)


# A date right after a record verb says when something was written down, not when he starts:
# "Start date wording: decided 30 Oct 2026 by ..." is a record of the decision.
RECORD = re.compile(r"\b(?:decided|updated|verified|checked|audited|rewritten|recorded|read)(?:\s+on)?\s*$", re.I)


def contradicts(line, allowed):
    for m in START.finditer(line):
        window = line[m.end():m.end() + WINDOW]
        for dm in DATE.finditer(window):
            t = dm.group(0)
            if t.strip().lower() == "may" or RECORD.search(window[:dm.start()]):
                continue
            d = norm(t)
            if not any(d == a or d in a or a in d for a in allowed):
                return True
    return False


def check(text, sa):
    allowed = dates(value_text(sa["start_date"]))
    return [("start_date", n, l.strip()) for n, l in enumerate(text.splitlines(), 1) if contradicts(l, allowed)]


def main(argv=None):
    p = argparse.ArgumentParser()
    p.add_argument("--standing")
    p.add_argument("--tracker")
    p.add_argument("--ledger")
    p.add_argument("--skip-already-applied", action="store_true")
    p.add_argument("packs", nargs="+")
    a = p.parse_args(argv)
    if not a.skip_already_applied:
        import already_applied as aa
        aa_argv = []
        if a.tracker:
            aa_argv += ["--tracker", a.tracker]
        if a.ledger:
            aa_argv += ["--ledger", a.ledger]
        rc = aa.main(aa_argv + a.packs)
        if rc:
            return rc
    try:
        sa = standing.load(a.standing)
    except standing.StandingError as e:
        sys.exit(f"pack_check: {e}")
    bad = 0
    for f in a.packs:
        with open(f, encoding="utf-8") as fh:
            hits = check(fh.read(), sa)
        bad += len(hits)
        for k, n, _ in hits:
            print(f"{f}:{n}: contradicts standing key {k}")
    return 1 if bad else 0


if __name__ == "__main__": sys.exit(main())
