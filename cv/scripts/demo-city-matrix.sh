#!/usr/bin/env bash
# Build four example-persona CVs tailored by city and public role title.
# Usage: bash cv/scripts/demo-city-matrix.sh [outdir]
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
OUT="${1:-/tmp/kanithanj-cv-matrix}"
exec python3 cv/verify/matrix.py demo --out "$OUT"
