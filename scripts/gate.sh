#!/usr/bin/env bash
# Push-to-main gates from WORKING-GRAPH.md, in order. Any failure stops the push.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
step() { printf '\n== gate %s: %s\n' "$1" "$2"; }
# FREEZE: stop before any work. Remove the file to resume.
if [ -e FREEZE ] || [ -n "${KANITHANJ_FREEZE:-}" ]; then echo "FREEZE present: gate stopped"; exit 3; fi
# Passed gates are recorded per commit SHA in tstack-state (effect kind gate-pass).
# A rerun on the same clean SHA skips them; a new SHA, a dirty tree or GATE_FORCE=1 reruns all.
SHA=$(git rev-parse --short HEAD)
CACHE=0
if command -v tstack-state >/dev/null && [ -z "${GATE_FORCE:-}" ] && [ -z "$(git status --porcelain)" ]; then CACHE=1; fi
passed() { [ "$CACHE" = 1 ] && tstack-state effect check --key "gate:$SHA:$1" | grep -q '"done": true'; }
mark() { if [ "$CACHE" = 1 ]; then tstack-state effect record --key "gate:$SHA:$1" --kind gate-pass --ref "$SHA" >/dev/null; fi; }
run() { # run ID LABEL CMD...
  local id="$1" label="$2"; shift 2
  step "$id" "$label"
  if passed "$id"; then echo "skip: passed on $SHA"; return 0; fi
  "$@"
  mark "$id"
}
g1() { gitleaks git . --no-banner --redact; gitleaks dir . --no-banner --redact; gitleaks protect --staged --no-banner --redact; }
g6() { if [ -f eval/scoreboard.json ]; then cargo run -q -p kanithanj-eval -- --check eval/scoreboard.json; else echo "n/a (no scoreboard yet)"; fi; }
g6b() { python3 -m unittest discover -s loop; python3 loop/scoreboard.py --check; }
# pull.json and pull_desc.json are verbatim third-party job titles (public data), so the SI wording rule does not apply to it.
g8() {
  bad=$(git ls-files -z | grep -zv -e '^surfaces/' -e '^scripts/gate.sh$' -e '^contract/fixtures/selection/pull.json$' -e '^contract/fixtures/selection/pull_desc.json$' | xargs -0 grep -nIE 'mzapan|/home/[a-z]|/Users/[a-z]|100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.[0-9]+\.[0-9]+|\bAI\b' | grep -v '"AI"' || true)
  if [ -n "$bad" ]; then echo "$bad"; return 1; fi
  echo ok
}
run 1 gitleaks g1
run 2 fmt cargo fmt --all -- --check
run 3 clippy cargo clippy --workspace --all-targets -- -D warnings
run 4-5 "tests (contract, behaviour, S1 rules, actions, golden)" cargo test --workspace
run 6 "eval scoreboard" g6
step 7 views
echo "n/a here: surfaces/lab is owned by Kanithanj Desk and runs in its own CI job"
run 6b "loop scoreboard" g6b
run 8 hygiene g8
step 9 "CI on main"
echo "checked after push: gh run watch"
