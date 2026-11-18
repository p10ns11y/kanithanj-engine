#!/usr/bin/env bash
# Optional smoke check of the live app with agent-browser (a browser automation CLI for SI agents; very new).
#   scripts/smoke-agent-browser.sh [URL]        # default http://127.0.0.1:4180/
# agent-browser is NOT a dependency of this repo: it is not in package.json, the lockfile or CI. Each person who
# wants this check installs it themselves, at exactly the version below:
#   npm install -g agent-browser@0.42.0
# Without it (or with another version) this script says "skipped" and exits 0. AGENT_BROWSER=/path/to/agent-browser
# points at a copy that is not on PATH. The check only reads the page and follows the navigation: it presses nothing
# that changes a fact, starts an application or sends anything.
set -uo pipefail
WANT=0.42.0
URL=${1:-http://127.0.0.1:4180/}
AB=${AGENT_BROWSER:-$(command -v agent-browser || true)}
if [ -z "$AB" ] || [ ! -x "$AB" ]; then echo "skipped: agent-browser is not installed (to use this check: npm install -g agent-browser@$WANT)"; exit 0; fi
HAVE=$("$AB" --version 2>/dev/null | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | head -1)
if [ "$HAVE" != "$WANT" ]; then echo "skipped: found agent-browser ${HAVE:-unknown}, this check is written for exactly $WANT"; exit 0; fi
if ! curl -fsS -o /dev/null "${URL%/}/api/setup"; then echo "skipped: the app is not running at $URL (start it with scripts/lab-demo.sh)"; exit 0; fi

fail=0
ok() { echo "ok   $1"; }
bad() { echo "FAIL $1"; fail=1; }
has() { if printf '%s' "$2" | grep -q -- "$3"; then ok "$1"; else bad "$1 (expected: $3)"; fi; }
trap '"$AB" close >/dev/null 2>&1 || true' EXIT

"$AB" open "${URL%/}/#/today" >/dev/null 2>&1 || { bad "open the app"; exit 1; }
"$AB" wait 800 >/dev/null 2>&1
has "the title names the place" "$("$AB" get title 2>&1)" "kanithanj"
SNAP=$("$AB" snapshot 2>&1)
has "shared navigation: Today" "$SNAP" "Today"
has "shared navigation: Find" "$SNAP" "Find"
has "shared navigation: Applications" "$SNAP" "Applications"
has "shared navigation: Your facts" "$SNAP" "Your facts"
has "a More button" "$SNAP" "More"
"$AB" open "${URL%/}/#/find" >/dev/null 2>&1; "$AB" wait 800 >/dev/null 2>&1
has "the address names the place (Find)" "$("$AB" get title 2>&1)" "Find a job"
has "extras are off: no ui-sdk element on the page" "$("$AB" eval "document.querySelectorAll('ui-tooltip').length" 2>&1)" "0"
has "extras are off: no agent badge" "$("$AB" eval "document.querySelectorAll('.agent-badge').length" 2>&1)" "0"
# WebMCP half: only a browser started with the WebMCP flag has it, so "skipped" here is expected, not a failure.
if printf '%s' "$("$AB" eval "'modelContext' in navigator || 'modelContext' in document" 2>&1)" | grep -q true; then
  "$AB" open "${URL%/}/?agent=on#/today" >/dev/null 2>&1; "$AB" wait 1000 >/dev/null 2>&1
  has "WebMCP: the badge shows once tools are registered" "$("$AB" eval "document.querySelectorAll('.agent-badge').length" 2>&1)" "1"
  "$AB" eval "localStorage.setItem('kanithanj.agent','off')" >/dev/null 2>&1
else
  echo "skip WebMCP: this browser has no WebMCP (it needs a flag); nothing was registered"
fi
exit $fail
