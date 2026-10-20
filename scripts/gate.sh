#!/usr/bin/env bash
# Push-to-main gates from WORKING-GRAPH.md, in order. Any failure stops the push.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
step() { printf '\n== gate %s: %s\n' "$1" "$2"; }
step 1 gitleaks
gitleaks git . --no-banner --redact
gitleaks dir . --no-banner --redact
gitleaks protect --staged --no-banner --redact
step 2 fmt
cargo fmt --all -- --check
step 3 clippy
cargo clippy --workspace --all-targets -- -D warnings
step 4-5 "tests (contract, behaviour, S1 rules, actions, golden)"
cargo test --workspace
step 6 "eval scoreboard"
if [ -f eval/scoreboard.json ]; then cargo run -q -p kanithanj-eval -- --check eval/scoreboard.json; else echo "n/a (no scoreboard yet)"; fi
step 7 views
echo "n/a here: surfaces/lab is owned by Kanithanj Desk and runs in its own CI job"
step 6b "loop scoreboard"
python3 -m unittest discover -s loop
python3 loop/scoreboard.py --check
# pull.json and pull_desc.json are verbatim third-party job titles (public data), so the SI wording rule does not apply to it.
step 8 hygiene
bad=$(git ls-files -z | grep -zv -e '^surfaces/' -e '^scripts/gate.sh$' -e '^contract/fixtures/selection/pull.json$' -e '^contract/fixtures/selection/pull_desc.json$' | xargs -0 grep -nIE 'mzapan|/home/[a-z]|/Users/[a-z]|100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.[0-9]+\.[0-9]+|\bAI\b' | grep -v '"AI"' || true)
if [ -n "$bad" ]; then echo "$bad"; exit 1; fi
echo ok
step 9 "CI on main"
echo "checked after push: gh run watch"
