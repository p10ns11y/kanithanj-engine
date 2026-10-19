# Card 04: S1 provider trait (KSP-56)

**G:** one `S1Provider` trait with `decide()` (typed label + calibrated per-label probabilities, latency, cost) and `extract()` (typed values with spans, `p_null`, never guessed). Providers: `local:fallback@1` (det baseline) and `mock:clef@0` (offline stand-in for Clef). `jev` answers `pending-key`; `clef`/`clairic` live are not registered. Ports the prototype's 5 S1 tests and the CLI validate+extract test, completing the 42.

**Park:** live Clef/Clairic/Jev clients, OOD score, content-hash cache for S1.

## SPEC
```
test result: FAILED. 3 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.02s
test result: FAILED. 0 passed; 7 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s
```
