#!/usr/bin/env bash
# Durable loop helpers on top of tstack-state (p10ns11y/plugins tstack).
# Every side effect carries a key "<chunk>:<sha>:<kind>"; a repeated key is a no-op.
#   loop-effect.sh step-start CHUNK STEP        -> prints step id (same id if still running)
#   loop-effect.sh step-end ID ok|fail
#   loop-effect.sh check KEY                    -> exit 0 if already done, 1 if not
#   loop-effect.sh record KEY KIND [REF]
#   loop-effect.sh append-run ROW_JSON_FILE     -> appends to loop/runs.jsonl once per chunk+sha
# Linear comment: `check CHUNK:SHA:linear-comment` before posting, `record ... linear-comment URL` after.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
TS="${TSTACK_STATE:-tstack-state}"
MAP="${LOOP_MAP:-kanithanj}"
command -v "$TS" >/dev/null || { echo "tstack-state not on PATH (run plugins/tstack/scripts/install.sh)" >&2; exit 2; }
field() { python3 -c 'import json,sys; print(json.loads(sys.argv[1])[sys.argv[2]])' "$1" "$2"; }
ensure_stage() {
  "$TS" map put --id "$MAP" --g "ship kanithanj chunks" >/dev/null
  "$TS" stage put --map "$MAP" --id "$1" --class Do --a 1 --m 2 --b 4 --label "chunk $1" >/dev/null
}
case "${1:-}" in
  step-start)
    chunk="$2"; step="$3"; ensure_stage "$chunk"
    out="$("$TS" step start --map "$MAP" --stage "$chunk" --step "$step")"
    [ "$(field "$out" resumed)" = "True" ] && echo "resuming unfinished step $step of $chunk" >&2
    field "$out" id ;;
  step-end) "$TS" step end --id "$2" --status "$3" >/dev/null ;;
  check)
    out="$("$TS" effect check --key "$2")"
    [ "$(field "$out" done)" = "True" ] ;;
  record) "$TS" effect record --key "$2" --kind "$3" ${4:+--ref "$4"} >/dev/null ;;
  append-run)
    row="$2"
    chunk="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["chunk"])' "$row")"
    sha="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["sha"])' "$row")"
    key="$chunk:$sha:log-row"
    if "$0" check "$key"; then echo "skip: $key already logged"; exit 0; fi
    # Crash window between append and record: the file itself is the second guard.
    if ! python3 - "$row" loop/runs.jsonl <<'PY'
import json, sys
row = json.load(open(sys.argv[1]))
for line in open(sys.argv[2]):
    if line.strip():
        old = json.loads(line)
        if old.get("chunk") == row["chunk"] and old.get("sha") == row["sha"]:
            sys.exit(1)
with open(sys.argv[2], "a") as f:
    f.write(json.dumps(row, ensure_ascii=False) + "\n")
PY
    then echo "skip: row already in runs.jsonl"; fi
    "$0" record "$key" log-row "$sha"
    echo "logged $key" ;;
  *) sed -n '2,10p' "$0" >&2; exit 2 ;;
esac
