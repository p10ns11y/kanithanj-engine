#!/usr/bin/env bash
# Rebuild the synthetic ledger CV and compare its sha256 to the committed golden.
# Uses SOURCE_DATE_EPOCH=0 and the vendored fonts, same as release.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
export SOURCE_DATE_EPOCH=0
typst compile cv/templates/ledger/main.typ "$WORK/cv.pdf" --root cv \
  --font-path cv/fonts --ignore-system-fonts \
  --input data=fixtures/cv.synthetic.json --input w=SI
got="$(sha256sum "$WORK/cv.pdf" | awk '{print $1}')"
want="$(tr -d ' \n' < cv/fixtures/golden/cv.synthetic.ledger.SI.pdf.sha256)"
if [ "$got" != "$want" ]; then
  echo "golden PDF mismatch" >&2
  echo "  got      $got" >&2
  echo "  expected $want" >&2
  exit 1
fi
echo "golden PDF ok $got"
