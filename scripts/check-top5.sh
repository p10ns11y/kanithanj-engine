#!/usr/bin/env bash
# KSP-51: diff `kanithanj today` top 5 on the 17 Oct fixture against the recorded 17 Oct shortlist.
# Exit 0 only when the set matches exactly; exit 1 prints the diff. Synthetic temp home, no real data.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
fx="$root/crates/core/tests/fixtures/top5-2026-10-17"
bin="${KANITHANJ_BIN:-$root/target/debug/kanithanj}"
home="$(mktemp -d)"; trap 'rm -rf "$home"' EXIT
"$bin" --home "$home" --now 2026-10-17T19:47:00+00:00 today --run run-top5-check \
  --profile "$fx/profile.json" --postings "$fx/postings.json" --scores "$fx/scores.json" >/dev/null
python3 - "$home/runs/run-top5-check.jsonl" "$fx/reference.json" <<'PY'
import json, sys
ev = [json.loads(l) for l in open(sys.argv[1]) if l.strip()]
got = [r["posting_id"] for r in [e for e in ev if e["step"] == "pick" and e["status"] == "needs_user"][-1]["data"]["ranked"]]
want = json.load(open(sys.argv[2]))["top5"]
print("got     ", got); print("want    ", want)
print("overlap ", len(set(got) & set(want)), "of", len(want))
print("missing ", sorted(set(want) - set(got))); print("extra   ", sorted(set(got) - set(want)))
sys.exit(0 if set(got) == set(want) else 1)
PY
