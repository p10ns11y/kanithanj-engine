"""Daily pack start date. The only source is the standing answers.

Nothing in this file is a date. A previous pack's date is not copied:
every start-date line is replaced by the standing value, or dropped
when a line was already written. Load the file with standing.load:
STANDING_ANSWERS, an explicit path, or local/standing-answers.local.json.
"""
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import standing  # noqa: E402

CLAIM = re.compile(r"start date", re.I)


def render(text, sa):
    value = sa["start_date"]
    if not isinstance(value, str) or not value.strip():
        raise standing.StandingError("standing answers: start_date must be text")
    value = value.strip()
    out = []
    seen = False
    for line in text.splitlines():
        if CLAIM.search(line):
            if not seen:
                out.append(f"- Start date: {value}")
                seen = True
            continue
        out.append(line)
    if not seen:
        out.append(f"- Start date: {value}")
    body = "\n".join(out)
    if not body.endswith("\n"):
        body += "\n"
    return body


def write_pack(text, path=None):
    return render(text, standing.load(path))
