#!/usr/bin/env bash
# KSP-51: run `kanithanj today` on the pinned 17 Oct fixture.
# Exit 0 when the top 5 equals the pinned engine pick exactly AND shares at least
# min_human_overlap ids with the 17 Oct human pick. Synthetic temp home, no real data.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
fx="$root/crates/core/tests/fixtures/top5-2026-10-17"
bin="${KANITHANJ_BIN:-$root/target/debug/kanithanj}"
home="$(mktemp -d)"; trap 'rm -rf "$home"' EXIT
"$bin" --home "$home" --now 2026-10-17T19:47:00+00:00 today --run run-top5-check \
  --profile "$fx/profile.json" --postings "$fx/postings.json" --scores "$fx/scores.json" \
  --ledger "$fx/ledger.jsonl" >/dev/null
python3 - "$home/runs/run-top5-check.jsonl" "$fx/reference.json" <<'PY'
import json, sys
ev = [json.loads(l) for l in open(sys.argv[1]) if l.strip()]
got = [r["posting_id"] for r in [e for e in ev if e["step"] == "pick" and e["status"] == "needs_user"][-1]["data"]["ranked"]]
ref = json.load(open(sys.argv[2]))
want, engine, floor = ref["top5"], ref["engine_top5"], ref["min_human_overlap"]
n = len(set(got) & set(want))
print("got     ", got); print("engine  ", engine); print("human   ", want)
print("engine   match" if got == engine else "engine   DIFF")
print(f"human    {n} of {len(want)} (floor {floor})")
print("missing ", sorted(set(want) - set(got))); print("extra   ", sorted(set(got) - set(want)))
sys.exit(0 if got == engine and n >= floor else 1)
PY
