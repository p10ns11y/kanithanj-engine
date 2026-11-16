#!/usr/bin/env bash
# Live lab on 127.0.0.1 (KSP-55 live). One command: build, one-time history import, run core + bridge + UI.
#   scripts/lab-live.sh PACKS_DIR [DATA_DIR]
# PACKS_DIR  the application packs folder (personal data, read at runtime, never committed).
# DATA_DIR   optional folder with: jobindex/jobs.jsonl, posting-check/posting_check.py, job-sources/{live_roles_desc.json,
#            source_rank.csv,pull_desc.py}, private.json, legacy/{ledger.json,WATCHLIST.json},
#            linkedin/ (official export: Positions.csv, Skills.csv), github-repos.json (gh api users/p10ns11y/repos;
#            github-repos-manifests.json from scripts/github-manifests.py is used when present), cv/CLAIMS.md.
#            Missing parts are skipped; imports are idempotent and every fact enters as check.
# Env overrides: PORT (4180), KANITHANJ_HOME (~/.local/share/kanithanj-live), KANITHANJ_JOBS, KANITHANJ_ONLY
# (default elevenlabs,modal,legora,lovable), LEGACY_DB (~/.local/share/collab-finder/collab-finder.db), REIMPORT=1.
# Stop: Ctrl-C (stops the core too). Nothing is ever submitted: you press Submit on the real site.
set -euo pipefail
[ $# -ge 1 ] || { sed -n 2,11p "$0"; exit 2; }
ROOT=$(cd "$(dirname "$0")/.." && pwd)
PACKS=$(cd "$1" && pwd); DATA=${2:-}
[ -n "$DATA" ] && DATA=$(cd "$DATA" && pwd)
H=${KANITHANJ_HOME:-$HOME/.local/share/kanithanj-live}; mkdir -p "$H"
opt() { [ -n "$DATA" ] && [ -e "$DATA/$1" ] && echo "$DATA/$1" || true; }

echo "== build core"; (cd "$ROOT" && cargo build -q --release -p kanithanj-cli -p kanithanj-app)
echo "== build live UI + bridge"; (cd "$ROOT/surfaces/lab" && { [ -d node_modules ] || npm ci --silent; } && npm run -s build:live >/dev/null)

APPDB="$H/app.db"; LEGACY=${LEGACY_DB:-$HOME/.local/share/collab-finder/collab-finder.db}
if [ ! -e "$APPDB" ] || [ -n "${REIMPORT:-}" ]; then
  echo "== one-time import into $APPDB (old DB opened read-only)"
  args=(); [ -e "$LEGACY" ] && args+=(--legacy "$LEGACY")
  L=$(opt legacy/ledger.json); [ -n "$L" ] && args+=(--ledger "$L")
  W=$(opt legacy/WATCHLIST.json); [ -n "$W" ] && args+=(--watchlist "$W")
  python3 "$ROOT/scripts/appdb.py" import --db "$APPDB" "${args[@]}"
fi

CV=$PACKS/2026-10-21-cv-independent-rewrite
export PORT=${PORT:-4180} AGUI_PORT=${AGUI_PORT:-4181} KANITHANJ_HOME=$H KANITHANJ_BIN=$ROOT/target/release/kanithanj \
  KANITHANJ_UI=$ROOT/surfaces/lab/live/dist KANITHANJ_PACKS_DIR=$PACKS KANITHANJ_ONLY=${KANITHANJ_ONLY-elevenlabs,modal,legora,lovable} \
  KANITHANJ_CLAIMS=$CV/CLAIMS.md KANITHANJ_CV_DIR=$CV KANITHANJ_APPDB=$APPDB KANITHANJ_APPDB_PY=$ROOT/scripts/appdb.py \
  KANITHANJ_JOBS=${KANITHANJ_JOBS:-$(opt jobindex/jobs.jsonl)} KANITHANJ_POSTING_CHECK=$(opt posting-check/posting_check.py) \
  KANITHANJ_PULL=$(opt job-sources/live_roles_desc.json) KANITHANJ_PULL_SCRIPT=$(opt job-sources/pull_desc.py) \
  KANITHANJ_SOURCE_RANK=$(opt job-sources/source_rank.csv) KANITHANJ_PRIVATE=$(opt private.json) \
  KANITHANJ_SELECT_CONFIG=$ROOT/contract/fixtures/selection \
  KANITHANJ_STATE_BIN=$ROOT/target/release/kanithanj-state KANITHANJ_STATE_DB=${KANITHANJ_STATE_DB:-$H/kanithanj.db}
echo "== open http://127.0.0.1:$PORT/  (Ctrl-C stops it)"
[ -n "$DATA" ] && [ -d "$DATA/linkedin" ] && "$KANITHANJ_STATE_BIN" "$KANITHANJ_STATE_DB" import-linkedin "$DATA/linkedin" || true
[ -n "$KANITHANJ_JOBS" ] && [ -f "$KANITHANJ_JOBS" ] && "$KANITHANJ_STATE_BIN" "$KANITHANJ_STATE_DB" ingest-postings "$KANITHANJ_JOBS" || true
[ -n "$KANITHANJ_PULL" ] && [ -f "$KANITHANJ_PULL" ] && "$KANITHANJ_STATE_BIN" "$KANITHANJ_STATE_DB" ingest-postings "$KANITHANJ_PULL" || true
GH=$(opt github-repos-manifests.json); [ -n "$GH" ] || GH=$(opt github-repos.json)
[ -n "$GH" ] && "$KANITHANJ_STATE_BIN" "$KANITHANJ_STATE_DB" import-github "$GH" || true
CVC=$(opt cv/CLAIMS.md); [ -n "$CVC" ] && "$KANITHANJ_STATE_BIN" "$KANITHANJ_STATE_DB" import-cv "$CVC" || true
[ -n "${NO_OPEN:-}" ] || export KANITHANJ_OPEN=1
exec node "$ROOT/surfaces/lab/live/bridge/server.js"
