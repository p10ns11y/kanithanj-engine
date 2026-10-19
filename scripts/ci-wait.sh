#!/usr/bin/env bash
# Gate 9: wait for CI on a pushed SHA and print conclusion + job results.
set -euo pipefail
sha=$(git rev-parse "${1:-HEAD}")
for _ in $(seq 1 30); do
  rid=$(gh run list --json databaseId,headSha -q ".[] | select(.headSha==\"$sha\") | .databaseId" | head -1)
  [ -n "$rid" ] && break; sleep 5
done
gh run watch "$rid" >/dev/null 2>&1 || true
gh run view "$rid" --json conclusion,url,jobs -q '.conclusion+" "+.url+" "+([.jobs[]|.name+":"+.conclusion]|join(","))'
