# KSP-137 slice 1

View-free. No screen code.

- `submit_reachable(ep, None)` is false for every `EntryPoint` in `ENTRY_POINTS`.
- A signed manifest for the fictional firm Example Widgets AB builds an id. Only `ApplyCli` then reaches submit.
- A tampered signature, an unknown pack id, or a changed pack hash does not build an id.
- `SignedApprovalId` fields are private. A struct literal outside the module does not compile.
- The match on `EntryPoint` has no wildcard. Every `[[bin]]` and every auto-apply `*.mjs` script maps to an entry point.
- The audit check is untouched, including exit 3.

`cargo test -p kanithanj-autoapply --test submit_needs_approval --locked`

Cargo also builds `crates/app/src/bin/*.rs` without a `[[bin]]` table (`kanithanj-acp`, `kanithanj-mcp`, `kanithanj-state`). This scan does not see those files.
