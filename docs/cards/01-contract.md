# Card 01: event contract (KSP-51, routing fields KSP-56)

**G:** the Rust core validates every event and user action against contract v0 exactly as the JSON Schemas do; the 10 contract tests pass; the core's synthetic run equals `contract/fixtures/events.jsonl` field for field; the core accepts the six user actions and emits apply `focus_field.done|failed`.

**Invariants:** pick/done and confirm/done are human only. SI never submits. Fixtures are synthetic and never edited.

**Park (listed, not worked):** AG-UI transport, view replay, S2 client, real S1 providers.

## SPEC: failing tests (expected: todo!() stubs)
```
test result: ok. 0 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s
test result: FAILED. 1 passed; 9 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s
test result: FAILED. 1 passed; 10 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s
test result: ok. 0 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s
```
