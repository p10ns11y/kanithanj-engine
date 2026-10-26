"""Shared-schema contract check (feature 6).

Validates every fixture with the reference jsonschema library, independently of the
Rust validator: golden events and actions must pass, every invalid case must fail.
Synthetic fixtures only. Exit 1 on any disagreement.
"""
import json
import pathlib
import sys

from jsonschema import Draft202012Validator
from referencing import Registry, Resource

ROOT = pathlib.Path(__file__).resolve().parents[2]
SCHEMAS = ROOT / "contract" / "schemas"


def load(p):
    return json.loads(p.read_text())


def lines(p):
    return [json.loads(l) for l in p.read_text().splitlines() if l.strip()]


def main():
    docs = {p.name: load(p) for p in sorted(SCHEMAS.glob("*.schema.json"))}
    for name, s in docs.items():
        Draft202012Validator.check_schema(s)
    reg = Registry().with_resources(
        (s["$id"], Resource.from_contents(s)) for s in docs.values()
    )
    ev = Draft202012Validator(docs["event.schema.json"], registry=reg)
    act = Draft202012Validator(docs["action.schema.json"], registry=reg)
    bad = []
    cases = [
        ("core/tests/fixtures/events.jsonl", ev, True, None),
        ("contract/fixtures/actions.jsonl", act, True, None),
        ("contract/fixtures/lab-actions.jsonl", act, True, None),
        ("contract/fixtures/invalid-cases.jsonl", ev, False, "event"),
    ]
    n = 0
    for rel, v, want_ok, key in cases:
        for i, row in enumerate(lines(ROOT / rel), 1):
            n += 1
            doc = row[key] if key else row
            ok = v.is_valid(doc)
            if ok != want_ok:
                why = row.get("why_invalid", "") if key else next(iter(v.iter_errors(doc))).message
                bad.append(f"{rel}:{i}: expected {'valid' if want_ok else 'invalid'} ({why})")
    # CLI contract (kanithanj.cli/v1): goldens written by crates/app/tests/cli_contract.rs must validate,
    # and hand-made broken envelopes must not.
    cli = Draft202012Validator(docs["cli.schema.json"], registry=reg)
    for p in sorted((ROOT / "contract/fixtures/cli").glob("*.json")):
        n += 1
        errs = list(cli.iter_errors(load(p)))
        if errs:
            bad.append(f"{p.relative_to(ROOT)}: expected valid ({errs[0].message})")
    for i, doc in enumerate(lines(ROOT / "contract/fixtures/cli-invalid.jsonl"), 1):
        n += 1
        if cli.is_valid(doc["doc"]):
            bad.append(f"contract/fixtures/cli-invalid.jsonl:{i}: expected invalid ({doc['why_invalid']})")
    cv_schema = ROOT / "cv" / "schema" / "cv.schema.json"
    if cv_schema.is_file():
        cv = Draft202012Validator(load(cv_schema))
        for p in sorted((ROOT / "cv" / "fixtures").glob("cv*.json")):
            n += 1
            errs = list(cv.iter_errors(load(p)))
            if errs:
                bad.append(f"{p.relative_to(ROOT)}: expected valid ({errs[0].message})")
    for b in bad:
        print(b)
    print(f"schemas {len(docs)}, documents {n}, disagreements {len(bad)}")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
