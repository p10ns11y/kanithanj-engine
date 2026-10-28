#!/usr/bin/env bash
# make cv end to end on a synthetic fixture: idempotency, crash rerun, redaction, manifest.
# CV_DATA must be fictional (default: the repo fixture). Never point this at real data.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
DATA="${CV_DATA:-cv/fixtures/cv.release.json}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
OUT="$WORK/out"
KBIN="${KANITHANJ_BIN:-cargo run -q -p kanithanj-cli --}"
PHONE="$(python3 -c "import json,sys;print(json.load(open(sys.argv[1]))['person']['phone'])" "$DATA")"
test -n "$PHONE"
mk() { make -s cv KANITHANJ="$KBIN" CV_DATA="$DATA" CV_OUT="$OUT" >>"$WORK/log" 2>&1; }

echo "== make cv verifies once (cv release = build + verify)"
plan="$(make -n cv KANITHANJ=K CV_DATA=d CV_OUT=o)"
grep -q 'K cv release' <<<"$plan"
if grep -q 'cv verify' <<<"$plan"; then echo "make cv runs verify twice" >&2; exit 1; fi

echo "== make cv twice: byte-identical, no v2"
mk
grep -q '^built v1 ' "$WORK/log"
sha1="$(cd "$OUT/v1" && sha256sum cv.pdf public.json manifest.json)"
mk
grep -q '^unchanged v1 ' "$WORK/log"
test ! -e "$OUT/v2"
test "$sha1" = "$(cd "$OUT/v1" && sha256sum cv.pdf public.json manifest.json)"

echo "== fresh out dir rebuilds the same bytes (pinned SOURCE_DATE_EPOCH)"
make -s cv KANITHANJ="$KBIN" CV_DATA="$DATA" CV_OUT="$WORK/out2" >>"$WORK/log" 2>&1
cmp "$OUT/v1/cv.pdf" "$WORK/out2/v1/cv.pdf"

echo "== crash rerun: stale staging is cleared, result unchanged"
mkdir -p "$OUT/.staging-v2" && echo partial >"$OUT/.staging-v2/cv.pdf"
mk
test ! -e "$OUT/.staging-v2" && test ! -e "$OUT/v2"
test ! -e cv/.build || test -z "$(ls -A cv/.build)"

echo "== manifest matches files"
python3 - "$OUT/v1" <<'PY'
import hashlib, json, sys, pathlib
d = pathlib.Path(sys.argv[1]); m = json.loads((d / "manifest.json").read_text())
assert m["schema_version"] == 1 and m["version"] == 1 and m["release_format"] == 1, m
for f in ("cv.pdf", "public.json"):
    assert m["files"][f] == hashlib.sha256((d / f).read_bytes()).hexdigest(), f
PY

echo "== redaction: phone only inside cv.pdf, never in public.json/manifest/verify/logs"
pdftotext "$OUT/v1/cv.pdf" - | grep -qF "$PHONE"   # the PDF is the one place it belongs
for f in "$OUT"/v1/*.json "$WORK/log"; do
  if grep -qF "$PHONE" "$f" || grep -qi '"phone"' "$f"; then echo "phone leaked into $(basename "$f")" >&2; exit 1; fi
done
echo "cv release-check ok"
