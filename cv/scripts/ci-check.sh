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

echo "== cv release fixture (pinned fonts: page-2 fill 35%)"
K cv build --data cv/fixtures/cv.release.json --template ledger --output "$WORK/release.pdf"
test -s "$WORK/release.pdf"
echo "== cv fonts: Medium + SemiBold subsets embedded (weights render as designed)"
fonts="$(pdffonts "$WORK/release.pdf")"
for f in IBMPlexSans-Medm IBMPlexSans-SmBld IBMPlexSans; do
  grep -q "+${f}[[:space:]]" <<<"$fonts" || { echo "missing embedded font $f" >&2; echo "$fonts" >&2; exit 1; }
done

echo "== cv synthetic must fail G5 (pinned fonts: page-2 fill 24% < 30%)"
expect_build_fail_no_pdf cv/fixtures/cv.synthetic.json "$WORK/synthetic.pdf"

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

echo "== cv G3 layout fixture must fail"
python3 cv/verify/verify.py --data cv/fixtures/cv.synthetic.json \
  --layout cv/fixtures/layout.break-g3.json --report "$WORK/verify-g3.json" || true
assert_gate_fail "$WORK/verify-g3.json" G3

echo "== cv G4 layout fixture must fail"
python3 cv/verify/verify.py --data cv/fixtures/cv.synthetic.json \
  --layout cv/fixtures/layout.break-g4.json --report "$WORK/verify-g4.json" || true
assert_gate_fail "$WORK/verify-g4.json" G4

echo "== cv G2 must fail"
expect_build_fail_no_pdf cv/fixtures/cv.break-g2.json "$WORK/g2.pdf"
typst compile cv/templates/ledger/main.typ "$WORK/g2.pdf" --root cv --font-path cv/fonts --ignore-system-fonts \
  --input data=fixtures/cv.break-g2.json --input w=SI
python3 cv/verify/verify.py --data cv/fixtures/cv.break-g2.json --pdf "$WORK/g2.pdf" \
  --report "$WORK/verify-g2.json" || true
assert_gate_fail "$WORK/verify-g2.json" G2

echo "== cv G6 must fail"
expect_build_fail_no_pdf cv/fixtures/cv.break-g6.json "$WORK/g6.pdf"
typst compile cv/templates/ledger/main.typ "$WORK/g6.pdf" --root cv --font-path cv/fonts --ignore-system-fonts \
  --input data=fixtures/cv.break-g6.json --input w=SI
python3 cv/verify/verify.py --data cv/fixtures/cv.break-g6.json --pdf "$WORK/g6.pdf" \
  --report "$WORK/verify-g6.json" || true
assert_gate_fail "$WORK/verify-g6.json" G6

echo "== cv overlong must fail G5"
expect_build_fail_no_pdf cv/fixtures/cv.break-overlong.json "$WORK/overlong.pdf"
typst compile cv/templates/ledger/main.typ "$WORK/overlong.pdf" --root cv --font-path cv/fonts --ignore-system-fonts \
  --input data=fixtures/cv.break-overlong.json --input w=SI
python3 cv/verify/verify.py --data cv/fixtures/cv.break-overlong.json --pdf "$WORK/overlong.pdf" \
  --report "$WORK/verify-over.json" || true
assert_gate_fail "$WORK/verify-over.json" G5

echo "== cv G10 must fail on an unclaimed bullet id"
expect_build_fail_no_pdf cv/fixtures/cv.break-g10.json "$WORK/g10.pdf"
typst compile cv/templates/ledger/main.typ "$WORK/g10.pdf" --root cv --font-path cv/fonts --ignore-system-fonts \
  --input data=fixtures/cv.break-g10.json --input w=SI
python3 cv/verify/verify.py --data cv/fixtures/cv.break-g10.json --pdf "$WORK/g10.pdf" \
  --report "$WORK/verify-g10.json" || true
assert_gate_fail "$WORK/verify-g10.json" G10

echo "== cv city/role matrix (example persona, public role titles)"
python3 cv/verify/matrix.py demo --out "$WORK/matrix"

echo "== cv release (make cv) idempotency + redaction"
bash cv/scripts/release-check.sh

echo "== cv public projection (synthetic fixture, allowlist only)"
export KANITHANJ_CV_SOURCE=cv/fixtures/cv.synthetic.json
K cv project --source "$KANITHANJ_CV_SOURCE" --out "$WORK/public.json"
K cv check-public --file "$WORK/public.json"
python3 -c "
import json, copy, os, subprocess, sys
p=json.load(open('$WORK/public.json'))
blob=json.dumps(p)
assert 'phone' not in blob and 'mobile' not in blob
assert 'email' not in p.get('person', {})
assert 'schema' in p and 'person' in p
print('public projection ok')
"

echo "== cv check-public rejects synonym keys and value smuggling"
python3 -c "
import json
public = json.load(open('$WORK/public.json'))
def write(name, mutator):
    v = json.loads(json.dumps(public))
    mutator(v)
    json.dump(v, open('$WORK/bypass-' + name + '.json', 'w'))
def add_key(key):
    def mut(v):
        v.setdefault('experience', [{}])
        if not v['experience']:
            v['experience'] = [{}]
        v['experience'][0][key] = 'hidden'
    return mut
def add_location(text):
    def mut(v):
        v.setdefault('person', {})
        v['person']['location'] = text
    return mut
write('mobile-key', add_key('mobile'))
write('tel-key', add_key('tel'))
write('phone-value', add_location('+1 555 0100 Example City'))
write('email-value', add_location('Example City alex@example.com'))
"
for label in mobile-key tel-key phone-value email-value; do
  if K cv check-public --file "$WORK/bypass-${label}.json"; then
    echo "check-public accepted ${label}" >&2
    exit 1
  fi
done
echo "check-public bypasses rejected"

echo "== cv old paths become links and revert"
LINK_ROOT="$WORK/links"
mkdir -p "$LINK_ROOT/old"
printf '{"schema":1}\n' > "$LINK_ROOT/source.json"
printf '{"schema":1,"public":true}\n' > "$LINK_ROOT/public.json"
printf '{"schema":1,"other":true}\n' > "$LINK_ROOT/other.json"
cp "$LINK_ROOT/source.json" "$LINK_ROOT/old/cvdata.json"
KANITHANJ_CV_SOURCE="$LINK_ROOT/source.json" KANITHANJ_CV_PUBLIC="$LINK_ROOT/public.json"   bash cv/scripts/link-cv-paths.sh link "$LINK_ROOT/old/cvdata.json" public
test -L "$LINK_ROOT/old/cvdata.json"
test -f "$LINK_ROOT/old/cvdata.json.pre-single-source"
# Re-running link must keep the original backup and still be revertable.
KANITHANJ_CV_SOURCE="$LINK_ROOT/other.json" KANITHANJ_CV_PUBLIC="$LINK_ROOT/other.json"   bash cv/scripts/link-cv-paths.sh link "$LINK_ROOT/old/cvdata.json" public
test -L "$LINK_ROOT/old/cvdata.json"
test -f "$LINK_ROOT/old/cvdata.json.pre-single-source"
KANITHANJ_CV_SOURCE="$LINK_ROOT/source.json" bash cv/scripts/link-cv-paths.sh revert "$LINK_ROOT/old/cvdata.json"
test ! -L "$LINK_ROOT/old/cvdata.json"
cmp "$LINK_ROOT/old/cvdata.json" "$LINK_ROOT/source.json"
echo "link/revert ok"

echo "== cv golden snapshot (synthetic ledger PDF)"
bash cv/scripts/check-golden-pdf.sh

echo "cv ci-check ok"
