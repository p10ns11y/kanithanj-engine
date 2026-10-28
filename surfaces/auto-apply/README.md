# auto-apply (local only)

Dry-run by default. Nothing here submits unless **all** hold: `--live`, `KANITHANJ_LIVE_SUBMIT=1`,
an approved entry in a signed manifest for that exact pack (unchanged since approval), an existing
Ensembly ledger with no non-prepared row for the posting, and the rails (30/day, 8/hour,
3 per company per rolling 7 days, no `~/.kanithanj/KILL` or `/workspace/ops/kanithanj/STOP`).

```sh
cargo build -p kanithanj-autoapply             # builds target/debug/kanithanj-apply
B=target/debug/kanithanj-apply
$B preview --pack-root <dir> [--pack-root <dir>] [--order submit-order.md] [--ledger ledger.jsonl] --out preview.html
#   open preview.html, Approve/Skip (keys j k a s d), "Download approved manifest" -> approvals-YYYY-MM-DD.json
$B sign approvals-*.json --out manifest.json   # re-hashes packs, HMAC-SHA256 with ~/.kanithanj/approval.key (0600, created if missing)
$B verify-manifest manifest.json               # fails if any pack changed after approval
$B gate --pack <dir> [--ledger L] [--manifest M] [--live]   # JSON; exit 0 go, 2 stop

cd surfaces/auto-apply && npm install          # playwright-core only; uses system Chrome (CHROME_PATH to override)
node ashby.mjs --pack <dir> --url <ashby form url or local fixture> [--ledger L] [--out dir]
#   dry-run: fills from answers.local.json|answers.json + CV, stops before Submit, full-page screenshot
npm test                                        # mapper unit tests + e2e on a 127.0.0.1 fixture
```

Real packs, answers and CVs stay outside git. Field values are never printed.
