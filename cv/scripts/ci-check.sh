#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

if [ -n "${KANITHANJ_BIN:-}" ]; then
  K() { "$KANITHANJ_BIN" "$@"; }
else
  K() { cargo run -q -p kanithanj-cli -- "$@"; }
fi

assert_no_build_artifacts() {
  local out="$1"
  local parent
  parent="$(dirname "$out")"
  test ! -e "$out"
  if compgen -G "${parent}/.kanithanj-cv-"*.pdf >/dev/null; then
    echo "unexpected temp PDF under ${parent}" >&2
    ls -la "${parent}"/.kanithanj-cv-*.pdf >&2
    exit 1
  fi
}

assert_gate_fail() {
  local report="$1"
  local gate="$2"
  python3 -c "
import json, sys
f = [c for c in json.load(open('$report'))['checks'] if c['status'] == 'FAIL']
assert any(c['gate'] == '$gate' for c in f), f
"
}

expect_build_fail_no_pdf() {
  local data="$1"
  local out="$2"
  assert_no_build_artifacts "$out"
  set +e
  K cv build --data "$data" --template ledger --output "$out" >/dev/null 2>&1
  local code=$?
  set -e
  test "$code" -ne 0
  assert_no_build_artifacts "$out"
}

echo "== cv gate unit tests"
python3 -m unittest discover -s cv/verify -p 'test_*.py' -v

echo "== cv synthetic"
K cv build --data cv/fixtures/cv.synthetic.json --template ledger --output "$WORK/synthetic.pdf"
test -s "$WORK/synthetic.pdf"

echo "== cv synthetic real-shaped"
K cv build --data cv/fixtures/cv.synthetic.real-shaped.json --template ledger --output "$WORK/real-shaped.pdf"
test -s "$WORK/real-shaped.pdf"
python3 -c "
import json
c = json.load(open('$WORK/verify.json'))['checks']
bad = [x for x in c if x['status'] != 'PASS']
assert not bad, bad
"

echo "== cv build accepts data outside cv/"
cp cv/fixtures/cv.synthetic.real-shaped.json "$WORK/private-cv.json"
K cv build --data "$WORK/private-cv.json" --template ledger --output "$WORK/outside.pdf"
test -s "$WORK/outside.pdf"

echo "== cv long-url"
K cv build --data cv/fixtures/cv.break-long-url.json --template ledger --output "$WORK/long-url.pdf"
python3 -c "
import json
c = json.load(open('$WORK/verify.json'))['checks']
bad = [x for x in c if x['status'] != 'PASS']
assert not bad, bad
"

echo "== cv G1 layout fixture must fail"
python3 cv/verify/verify.py --data cv/fixtures/cv.synthetic.json \
  --layout cv/fixtures/layout.break-g1.json --report "$WORK/verify-g1.json" || true
assert_gate_fail "$WORK/verify-g1.json" G1

echo "== cv G2 must fail"
expect_build_fail_no_pdf cv/fixtures/cv.break-g2.json "$WORK/g2.pdf"
typst compile cv/templates/ledger/main.typ "$WORK/g2.pdf" --root cv \
  --input data=fixtures/cv.break-g2.json --input w=SI
python3 cv/verify/verify.py --data cv/fixtures/cv.break-g2.json --pdf "$WORK/g2.pdf" \
  --report "$WORK/verify-g2.json" || true
assert_gate_fail "$WORK/verify-g2.json" G2

echo "== cv G6 must fail"
expect_build_fail_no_pdf cv/fixtures/cv.break-g6.json "$WORK/g6.pdf"
typst compile cv/templates/ledger/main.typ "$WORK/g6.pdf" --root cv \
  --input data=fixtures/cv.break-g6.json --input w=SI
python3 cv/verify/verify.py --data cv/fixtures/cv.break-g6.json --pdf "$WORK/g6.pdf" \
  --report "$WORK/verify-g6.json" || true
assert_gate_fail "$WORK/verify-g6.json" G6

echo "== cv overlong must fail G5"
expect_build_fail_no_pdf cv/fixtures/cv.break-overlong.json "$WORK/overlong.pdf"
typst compile cv/templates/ledger/main.typ "$WORK/overlong.pdf" --root cv \
  --input data=fixtures/cv.break-overlong.json --input w=SI
python3 cv/verify/verify.py --data cv/fixtures/cv.break-overlong.json --pdf "$WORK/overlong.pdf" \
  --report "$WORK/verify-over.json" || true
assert_gate_fail "$WORK/verify-over.json" G5

echo "cv ci-check ok"
