# Card 02: N1 behaviour port (KSP-51)

**G:** the det lanes behave as the Python prototype (798baf5) did, proven by its tests ported to Rust first: event log (9), state machine (9), hard rules (9), sweep (6), CLI (3) = 36. The remaining 6 (S1 local provider 5, CLI validate+extract 1) land with card 04, where the S1 trait lives.

**Invariants:** append-only log, validate before write; pure hard rules; no network in tests; synthetic fixtures only.

**Park:** sources as a separate crate (extract in REFACTOR when a second consumer appears), keyring, real HTTP.

## SPEC (failing, todo!() stubs)
```
cli 0/3, log 1/9, machine 5/9 (legal() already exists from card 01), rules 0/9, sweep 0/6
```
