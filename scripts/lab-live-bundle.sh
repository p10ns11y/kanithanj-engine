#!/usr/bin/env bash
# Pack the live lab's local data into one folder for another machine (personal data: copy it privately, never commit).
#   scripts/lab-live-bundle.sh OUT_DIR   (on the box; the source paths below are box paths, override with env)
# Then on laptop-1:  scripts/lab-live.sh OUT_DIR/apply-packs OUT_DIR
set -euo pipefail
OUT=${1:?OUT_DIR}; mkdir -p "$OUT"/{jobindex,posting-check,job-sources,legacy}
OPS=${OPS:-/workspace/ops}
mkdir -p "$OUT/apply-packs" && tar -C "$OPS/apply-packs" --exclude=superseded -cf - . | tar -C "$OUT/apply-packs" -xf -
cp -f "$OPS/kanithanj/jobindex/jobs.jsonl" "$OPS/kanithanj/jobindex/jobs.schema.json" "$OUT/jobindex/" 2>/dev/null || echo "no job index yet"
cp -f "$OPS/posting-check/posting_check.py" "$OUT/posting-check/"
cp -f "$OPS/job-sources/live_roles_desc.json" "$OPS/job-sources/source_rank.csv" "$OPS/job-sources/pull_desc.py" "$OUT/job-sources/"
cp -f "$OPS/kanithanj/selection/private.json" "$OUT/"
cp -f "$OPS/week37-apply/ledger.json" "$OPS/apply-watch/WATCHLIST.json" "$OUT/legacy/"
du -sh "$OUT"
