# contract

Placeholder. The event contract (schemas, fixtures, contract tests) lands here in Phase 1.

## CLI contract (kanithanj.cli/v1)

`kanithanj-state <db> <today|today-last|match|filters>` print exactly one JSON envelope:
`{"schema":"kanithanj.cli/v1","command":…,"ok":true,"data":…}` or `{"…","ok":false,"error":…}` (exit 1).
Schema: `schemas/cli.schema.json`. Goldens on synthetic fixtures: `fixtures/cli/` (regenerate with
`UPDATE_GOLDEN=1 cargo test -p kanithanj-app --test cli_contract`); broken envelopes: `fixtures/cli-invalid.jsonl`.
Additive fields keep v1; renames or removals bump the version. UIs are thin clients of these commands.
