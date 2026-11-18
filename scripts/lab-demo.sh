#!/usr/bin/env bash
# Try the live lab with made-up sample data. No arguments, no personal data, nothing kept:
#   scripts/lab-demo.sh
# Builds once, makes a throwaway home with sample jobs, sample facts and one sample application, and opens the app.
# Env: PORT (4180), DEMO_HOME (a fresh temp folder), NO_OPEN=1 (do not open the browser), NO_BUILD=1 (use what is built).
# The app keeps running after this shell closes. Stop: kill "$(cat "$DEMO_HOME/lab-demo.pid")"
# (the pid file is next to the log, in the temp folder this script prints).
# Nothing is ever submitted: you press Submit on the real site.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
H=${DEMO_HOME:-$(mktemp -d "${TMPDIR:-/tmp}/kanithanj-demo.XXXXXX")}; mkdir -p "$H"
if [ -z "${NO_BUILD:-}" ]; then
  echo "== build core"; (cd "$ROOT" && cargo build -q --release -p kanithanj-cli -p kanithanj-app)
  echo "== build app"; (cd "$ROOT/surfaces/lab" && { [ -d node_modules ] || npm ci --silent; } && npm run -s build:live >/dev/null)
fi
STATE=$ROOT/target/release/kanithanj-state; DB=$H/kanithanj.db
if [ ! -e "$DB" ]; then
  node "$ROOT/surfaces/lab/scripts/demo-data.mjs" "$H/sample"
  "$STATE" "$DB" ingest-postings "$H/sample/jobs.jsonl"
  "$STATE" "$DB" import-cv "$ROOT/contract/fixtures/profile/cv-claims.md"
fi
export PORT=${PORT:-4180} AGUI_PORT=${AGUI_PORT:-$(( ${PORT:-4180} + 1 ))} KANITHANJ_HOME=$H KANITHANJ_BIN=$ROOT/target/release/kanithanj \
  KANITHANJ_UI=$ROOT/surfaces/lab/live/dist KANITHANJ_PACKS_DIR=$H/sample/packs KANITHANJ_ONLY= KANITHANJ_JOBS=$H/sample/jobs.jsonl \
  KANITHANJ_SELECT_CONFIG=$ROOT/contract/fixtures/selection KANITHANJ_STATE_BIN=$STATE KANITHANJ_STATE_DB=$DB KANITHANJ_DEMO=1
[ -n "${NO_OPEN:-}" ] || export KANITHANJ_OPEN=1
echo "== sample data in $H (delete the folder to start over)"
LOG=$H/lab-demo.log
echo "== app on http://127.0.0.1:${PORT} ; log $LOG"
# setsid starts a new session. The log file replaces the shell pipe, so closing the shell is not a broken pipe.
setsid node "$ROOT/surfaces/lab/live/bridge/server.js" >>"$LOG" 2>&1 </dev/null &
echo $! > "$H/lab-demo.pid"
echo "pid $(cat "$H/lab-demo.pid")"
