# c25 labels, rest (KSP-51) — standard

Spec, written before the build.

1. **Outcome schema v2** (`contract/schemas/outcome.schema.json`, `kanithanj.outcome/2`): location, remote, stage and posting_text are each a label `{value, source, confidence, estimate}`. A missing fact is `value: null, source: "unknown", confidence: 0`. An "assumed" basis stays `estimate: true` at confidence 0.3.
2. **Migration**: `kanithanj outcomes-migrate --in v1 --out v2`, idempotent (v2 rows pass through). Runs on the box file only; private outcomes never enter git. `select-eval` reads both shapes and uses saved posting text for role fit.
3. **`why` reads select traces**: rank of N, every gate with pass/FAIL and detail, every factor with value, weight, threshold, met, provenance and estimate flag.
4. **`extract` local fallback**: `$`/`€`/`£` amounts and ranges (no funding figures like `$781M`), month-name dates, phone numbers, and text fields from `Name: value` lines.

Done when: tests cover each; live run reports extract hit counts before/after on the 1112-posting pull and the migrated outcome unknown counts.
