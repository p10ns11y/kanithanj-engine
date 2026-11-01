# auto-apply (local only)

Dry-run by default. Nothing here submits unless **all** hold: `--live`, `KANITHANJ_LIVE_SUBMIT=1`,
an approved entry in a signed manifest for that exact pack folder and content (same canonical path,
same sha256), a `Domain:` line in PACK.md that owns the posting, a company audit of pass (or flag
with "I reviewed the flags"), the form URL being that approved posting, the submit lock on the
ledger, an existing Ensembly ledger with no non-prepared row for the posting, and the rails
(30/day, 8/hour, 3 per company per rolling 7 days, no `~/.kanithanj/KILL` or
`/workspace/ops/kanithanj/STOP`).

Company audit store: every command resolves it the same way: `--audits <company-audits.jsonl>`,
else `$KANITHANJ_AUDITS`, else `$KANITHANJ_AUDIT_STORE`. Nothing configured, or a path that is not
a file, is refused. The path used is printed by preview (and in the page footer), by sign, and in
the gate and filler JSON (`audit_store`).

`ashby.mjs --live` only runs `<checkout>/target/debug/kanithanj-apply` and refuses to start while
`CARGO_TARGET_DIR` or `KANITHANJ_APPLY_BIN` is set, or when that binary is a symlink, resolves outside
`<checkout>/target`, or is group- or world-writable; dry-run and the tests honour both variables. A relative
`CARGO_TARGET_DIR` resolves from the repo root (the folder the tests run cargo from).

```sh
cargo build -p kanithanj-autoapply             # builds ${CARGO_TARGET_DIR:-target}/debug/kanithanj-apply
B=${CARGO_TARGET_DIR:-target}/debug/kanithanj-apply
$B preview --pack-root <dir> [--pack-root <dir>] [--order submit-order.md] [--ledger ledger.jsonl] \
   --audits company-audits.jsonl [--manifest earlier-approvals.json] --out preview.html
#   open preview.html, Approve/Skip (keys j k a s d), "Download approved manifest" -> approvals-YYYY-MM-DD.json
#   --manifest: packs whose files changed since that approval are marked "approval void", no Approve
$B sign approvals-*.json --audits A --out manifest.json
#   needs you at a terminal: lists every approve entry on /dev/tty and signs only after you type
#   "I approve N". Re-hashes packs, re-checks audits, HMAC-SHA256 with ~/.kanithanj/approval.key (0600)
$B verify-manifest manifest.json               # fails if any pack changed after approval
$B gate --pack <dir> [--ledger L] [--manifest M] [--audits A] [--live --lock-token T]   # JSON; exit 0 go, 2 stop
$B lock acquire --ledger L   /   $B lock release --ledger L --token T   # one live run per ledger

cd surfaces/auto-apply && npm install          # playwright-core only; uses system Chrome (CHROME_PATH to override)
node ashby.mjs --pack <dir> --url <the pack's Ashby form url> [--ledger L] [--manifest M] [--key K] [--audits A] [--out dir]
#   dry-run: fills from answers.local.json|answers.json + CV, stops before Submit, full-page screenshot
#   live: refuses --cv and answers outside the pack; holds the ledger lock from gate to record
#   (a failed record keeps the lock: check the submission, then remove L.lock by hand)
#   dry-run on a real Ashby form only for packs the live gate would accept (signed approval, Domain:)
#   live re-runs the gate right before the click; after it, it waits for Ashby's confirmation.
#   No confirmation: exit 5, submitted "unknown", nothing recorded, lock kept, and the report's
#   record_manually holds the exact `record` command to run once you have checked it went through
npm test                                        # mapper unit tests + e2e on a 127.0.0.1 fixture
```

Tests only: `--test-fixture` lets the filler open a local fixture page, and a build with the
cargo feature `test-only-confirm` (built into `<target>/test-only-confirm`, never `<target>/debug`; `<target>` is `CARGO_TARGET_DIR` when set)
takes the sign confirmation from `KANITHANJ_TEST_ONLY_CONFIRM`, and only with a non-default `--key`.

Real packs, answers and CVs stay outside git. Field values are never printed.

Adding `Domain:` lines (one-off, packs live outside git):
`$B add-domain-lines --pack-root <dir>... --audits A` prints one JSON line per pack (dry run);
add `--write --backup <dir>` to edit. The domain comes from the apply link via the same rule the
gate uses (board slug or audited apply_url, or own careers host), must match exactly one audited
domain, and is inserted after the link line; nothing else in the file changes. Packs with no or
several matching audited domains are left unchanged and reported. Re-running changes nothing.
