#!/bin/sh
set -eu
cd "$(dirname "$0")"
if [ -z "${TLA2TOOLS_JAR:-}" ] || [ ! -f "$TLA2TOOLS_JAR" ]; then
  echo "set TLA2TOOLS_JAR to tla2tools.jar (TLA+ v1.7.4)" >&2
  exit 1
fi

run() {
  cfg=$1
  expect=$2
  dir=$(mktemp -d)
  set +e
  out=$(java -XX:+UseParallelGC -cp "$TLA2TOOLS_JAR" tlc2.TLC -workers 1 -nowarning -config "$cfg" -metadir "$dir" ApplyBatch.tla 2>&1)
  rc=$?
  set -e
  rm -rf "$dir"
  printf '%s\n' "$out"
  case $expect in
    pass)
      if [ "$rc" -ne 0 ]; then
        echo "TLC $cfg failed" >&2
        exit 1
      fi
      printf '%s\n' "$out" | grep -q "No error has been found."
      ;;
    violate:*)
      inv=${expect#violate:}
      if [ "$rc" -eq 0 ]; then
        echo "TLC $cfg was expected to violate $inv" >&2
        exit 1
      fi
      printf '%s\n' "$out" | grep -q "Invariant $inv is violated."
      ;;
    *)
      echo "bad expect $expect" >&2
      exit 1
      ;;
  esac
  echo "ok $cfg $expect"
}

run ApplyBatch.cfg pass
run ApplyBatch-unapproved.cfg violate:OnlyApproved
run ApplyBatch-resume.cfg violate:Idempotent
run ApplyBatch-ledger.cfg violate:Idempotent
