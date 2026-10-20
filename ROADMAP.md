# Roadmap

Every feature runs the working graph (`WORKING-GRAPH.md`): START → SPEC → BUILD → VERIFY → ADD_DELETE → IMPROVE → REFACTOR → GATE → TRACK. Red sends it to FIX; three failed fixes or anything needing him goes to PAUSE.

## Phase 1: core (KSP-51, KSP-56)

| # | Feature | START | SPEC | BUILD | VERIFY | ADD_DELETE | IMPROVE | REFACTOR | GATE | TRACK |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Event contract: 10 tests, golden run, six actions, focus_field | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] (e1aec0f) | [ ] |
| 2 | Behaviour port: 36 of 42 prototype tests (6 more in #4, 42/42) | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] (35e38b1) | [ ] |
| 3 | System 1 rules (failing tests first) | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] (7ca330a) | [ ] |
| 4 | S1 trait: decide() + extract(), local + mock-clef, jev pending-key | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] (808ec3b) | [ ] |
| 5 | Eval harness, 50 synthetic postings (mock-clef first; live Clef pending-decision; Jev pending-key) | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] (e2554f2) | [ ] |
| 6 | Shared-schema CI contract test (jsonschema job + Rust enum parity) | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [ ] |
| 7 | serve: JSON-line service (replay, step, act, status, quit) | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [ ] |
| 8 | today: det ranker over the 17 Oct fixture (4 of 5 reproduced; full G needs S2) | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [ ] |
| 9 | CLI loop: why, prepare, apply (URL only), submitted, followups | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [ ] |
| 10 | ingest: public pull -> postings, dedupe, open check, source reliability (measured) + yield (estimate) | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [ ] |
| 11 | select: gates, weighted factors, criteria %, per-factor trace, outcome eval (docs/SELECTION.md) | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [ ] |

TRACK (Linear comments) is done by Fleet Desk from the reported SHAs; this repo does not edit Linear.

## Phase 2

## Phase 3

## Reused, not reinvented

| Piece | From | Used for |
|---|---|---|
| premflow CLI (23c1562, via /premflow:init) | p10ns11y/plugins premflow | TRACK wins and notes |
| cargo-mutants 27.1.0 | upstream | VERIFY mutation score |
| rust-crap (craft/bin/rust-crap @ ce8bbe7) | p10ns11y/plugins craft | VERIFY CRAP; cannot score crates with external deps yet (gap logged) |
| @xstate/test 0.5.1 | upstream | gate 7, views only (surfaces/lab, Kanithanj Desk) |
| gitleaks 8.30.1 | upstream | gate 1 |
| pstack playbooks via pstack-map | p10ns11y/plugins pstack-map (Lauren Tan pstack, MIT) | tdd (SPEC), prove-it-works (VERIFY), blast-radius (ADD_DELETE), refactoring, shipping (GATE), bug-fix (FIX), pause-safely (PAUSE). Mapped, not copied. |
| Working graph | WORKING-GRAPH.md / .json | the loop above; gates in scripts/gate.sh |
