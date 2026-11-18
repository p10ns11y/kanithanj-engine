"""Load the local standing answers (start date, consents, pack defaults).

The file holds contact details, so it never enters git. Pass it by path,
or set STANDING_ANSWERS. The fallback is local/standing-answers.local.json
in this repo, which .gitignore keeps out of git.
"""
import json, os

KNOWN = {"_status", "_source", "phone", "salary", "relocation", "office_days_ok", "background_check_consent",
         "interview_recording_consent", "start_date", "self_ratings", "filler_policy", "consents", "cv",
         "flag_reviewed", "pack_defaults", "hold", "skip"}
REQUIRED = {"start_date"}
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DEFAULT = os.path.join(ROOT, "local", "standing-answers.local.json")

class StandingError(Exception): pass

def empty(v): return v is None or v == {} or v == [] or (isinstance(v, str) and not v.strip())

def validate(d):
    if not isinstance(d, dict): raise StandingError("standing answers: top level must be an object")
    if u := sorted(set(d) - KNOWN): raise StandingError(f"standing answers: unknown key(s) {u}")
    if m := sorted(REQUIRED - set(d)): raise StandingError(f"standing answers: missing required key(s) {m}")
    if e := sorted(k for k, v in d.items() if empty(v)): raise StandingError(f"standing answers: empty value(s) {e}")
    return d

def load(path=None):
    path = path or os.environ.get("STANDING_ANSWERS") or DEFAULT
    if not os.path.isfile(path): raise StandingError(f"standing answers: file not found: {path}")
    with open(path, encoding="utf-8") as f:
        return validate(json.load(f))
