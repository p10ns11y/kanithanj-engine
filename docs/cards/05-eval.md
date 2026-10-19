# Card 05: eval harness, 50 synthetic postings (KSP-56)

**G:** `kanithanj-eval` generates 50 synthetic postings with gold fields and a gold eligibility label, runs extract (Clairic role) then decide (Clef/Jev role) per provider, and writes `eval/scoreboard.json`: field F1 and empty-when-absent rate for extraction; accuracy, ECE, p50 latency and cost per 50 for decisions. Gate 6 fails if any metric is worse than the committed scoreboard.

**Rows:** `local:fallback@1`, `mock:clef@0` (offline stand-in, so its numbers describe the mock, not Clef). Jev = `pending-key` (his key). Live Clef/Clairic = `pending-decision` (a non-Grok remote model on his Cloudflare account: his call on terms and spend; see PAUSE).

**Park:** live providers, time-split holdout, reliability chart image.

## SPEC
```
test result: FAILED. 0 passed; 5 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s
```
