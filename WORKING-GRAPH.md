# kanithanj working graph (v1, 19 Oct 2026)

Drives every feature of `p10ns11y/kanithanj` (Rust core in `crates/`, views in `views/` with XState, three.js, WebGPU; Tauri shell in `desktop/`). Plan: `../kanithanj-rebuild-2026-10-18.md`. Machine: `WORKING-GRAPH.json`.
Seed states (his): Start → test and verify it really works → add or delete → improve → refactor before the next big feature. Added: SPEC (failing test first), GATE (push-to-main), FIX (failure loop), TRACK, PAUSE.

```mermaid
stateDiagram-v2
  [*] --> START
  START --> SPEC: G named, card admitted
  SPEC --> BUILD: failing tests committed locally
  BUILD --> VERIFY: tests compile
  VERIFY --> ADD_DELETE: all checks green
  VERIFY --> FIX: any check red
  ADD_DELETE --> IMPROVE: scope matches G
  IMPROVE --> REFACTOR: metric moved or no-op logged
  REFACTOR --> GATE: behaviour unchanged (same tests, same golden)
  GATE --> TRACK: pushed to main, CI green
  GATE --> FIX: local gate or CI red
  FIX --> VERIFY: fix committed
  FIX --> PAUSE: 3 failed fixes or HITL needed
  TRACK --> START: next feature
  TRACK --> [*]: phase G reached
  PAUSE --> START: him / unblock
```

## States

| State | Does | Tool (verified) | Entry gate | Exit gate | Evidence | Model · effort |
|---|---|---|---|---|---|---|
| START | Pick next Do from roadmap phase; name one checkable G | `/mission-map`, `/odysseus-core` (refuse Park detours), `/steer-log` (brief needs invariant card), pstack `session-pickup` | main CI green; previous TRACK done | G + invariant card; Park items listed, not worked | `docs/cards/<feature>.md` | grok-4.7 high (planning) |
| SPEC | Behaviour as failing tests: contract, golden, S1 rules, user actions | pstack `tdd` + `feature` playbook; skill `bdd-strategizer` | card admitted | new tests fail for the right reason | failing `cargo test` output in card | grok-4.7-xhigh-fast |
| BUILD | Smallest code to pass; det before s1 before s2 (plan §3) | `/craft` (specifier→coder); skills `peram_deterministic_saas`, `peram_si_service_harness`; `tauri-agentic` for desktop | failing tests exist | target tests pass | diff + test list | grok-4.7-xhigh-fast (feature) |
| VERIFY | Prove it really works with real commands, not claims | pstack `prove-it-works`; skills `verification-cockpit`, `adversarial-audit`; `layout-content-view` for views; `/craft` hardener: `craft/bin/rust-crap` + mutation score | BUILD green | fmt, clippy -D warnings, all tests, golden match, CRAP/mutation within budget, eval not regressed | `docs/verify/<feature>.txt` (cmd + output) | grok-4.7 high; optional cross-family review: Claude Code on mac-mini (ON HOLD) |
| ADD_DELETE | Add the missing edge case; delete dead code, unused deps, speculative flags | pstack `blast-radius`; `/dependency-harden`; `/eva` (emptiness: delete what G doesn't need) | VERIFY green | every file traces to G; `cargo machete`/unused clean | diff stat in card | grok-4.7 medium |
| IMPROVE | One metric per pass (latency, cost, S1 calibration, taps) | pstack `hillclimb` / `perf-issue` / `eval` playbooks; `/intelli-route` for det/s1/s2 lane choice | baseline measured | metric moved, one commit per win, or "no-op" logged | `eval/scoreboard.json` delta | grok-4.7-xhigh-fast (hillclimb) |
| REFACTOR | Simplify or extract before next big feature | pstack `refactoring`; `/arch-audit`, `/split-machine`, skill `mvu-refactor-plan`, `src-tree-reorganize` | IMPROVE done | same tests + golden pass; no behaviour diff | refactor note + green run | grok-4.7-xhigh-fast (refactoring) |
| GATE | Push straight to main | skill `tidy-commit-push`; pstack `shipping`; `gitleaks`; `tstack/bin/merge-check` | REFACTOR green | all push gates below pass locally, then CI on main green | SHA + CI run URL | grok-4.7 low |
| FIX | Red anything: repro → fix → back to VERIFY. Blocks new features | pstack `bug-fix` / `trace-forensics`; skill `looper` | red local gate or red CI on main | fix commit; returns to VERIFY | failing→passing output | grok-4.7-xhigh-fast (bug-fix) |
| TRACK | Ledger + issues + report | `premflow win`/`journal` (CLI), `/pulse-memory` (admit only traces that change next Do), Linear connector `save_comment`/`save_issue` | GATE green | KSP-49 + feature issue updated; SHA + counts to Fleet Desk | premflow row id + Linear comment | grok-4.7 low |
| PAUSE | Stop safely | pstack `pause-safely` | 3 FIX loops, missing key (Jev), HITL (secrets, auth, send) | him unblocks | card + leftover list | — |

## Push-to-main gates (GATE; all must pass, in order)

1. `gitleaks detect --no-banner --redact` (repo + new fixtures) and `gitleaks protect --staged`
2. `cargo fmt --all -- --check`
3. `cargo clippy --workspace --all-targets -- -D warnings`
4. `cargo test --workspace` (contract 10, ported behaviour 42, S1 rules, 6 user actions: choose, approve_answer, show_field, undo_fill, confirm_submitted, not_yet)
5. Golden: core output for the synthetic run equals `contract/fixtures/events.jsonl` field for field
6. Eval scoreboard `eval/scoreboard.json`: Clairic extraction (field F1, empty-when-absent rate) + Jev and Clef decisions (accuracy, ECE calibration, p50 latency, cost/50) on 50 synthetic postings; no metric below last main. Jev row = `pending-key` until his key arrives.
7. Views (when touched): XState machine tests (`@xstate/test` paths), `vitest`, `/layout-content-view`, `tauri build --debug` smoke
8. Synthetic data only; host label laptop-1; "SI" not "AI"; never force-push main
9. CI on main (actions pinned to SHAs) green, or next state is FIX

## Linear

KSP-49 parent: one comment per phase G. KSP-51 core features, KSP-56 S1/S2 routing + eval scoreboard, KSP-55 views (Kanithanj Desk owns design; core only emits events). Comment = SHA, test counts, scoreboard delta. Status moves only on TRACK.

## Per-feature checklist

- [ ] START: G named, `/mission-map` next Do, `/steer-log` card admitted, Park listed
- [ ] SPEC: failing tests first (contract / golden / S1 rule / action)
- [ ] BUILD: lane chosen det → s1 → s2; s2 never presses submit
- [ ] VERIFY: real commands pasted; CRAP + mutation on touched fns; golden + scoreboard checked
- [ ] ADD_DELETE: edge cases added, dead code/deps removed
- [ ] IMPROVE: one metric, baseline → after, or no-op logged
- [ ] REFACTOR: simplify/extract, same tests green
- [ ] GATE: 9 gates pass, pushed to main, CI green
- [ ] TRACK: premflow row, Linear comment, SHA + counts to Fleet Desk
- [ ] Red at any point → FIX first, no new feature

## Models

Grok models only in Cursor, never Composer. Effort fitted: low (GATE, TRACK), medium (ADD_DELETE), high (START, VERIFY), xhigh-fast (SPEC, BUILD, IMPROVE, REFACTOR, FIX). `~/.cursor/rules/pstack-models.mdc` not on the box; use pstack-map `models.md` snapshot, Grok rows only (non-Grok roles mapped to grok-4.7-xhigh-fast). Cross-family review: Claude Code on mac-mini, optional, ON HOLD.

## Verified vs assumed (19 Oct, from p10ns11y/plugins + p10ns11y/skills HEAD)

Verified in repos: mission-map, pulse-memory, odysseus-navigator (`/odysseus`, `/odysseus-core`, `on-kern`), premflow (commands + `pf-*` bins), craft (`/craft`, `rust-crap`, mutation-score), steer-log, intelli-route, arch-machine (`/arch-audit`), split-machine, eva-emptiness (`/eva`), dependency-harden, layout-content-view, tstack (`merge-check`), pstack-map (playbook map + models.md). Skills: verification-cockpit, adversarial-audit, tidy-commit-push, bdd-strategizer, mvu-refactor-plan, src-tree-reorganize, looper, tauri-agentic, peram_* set. Box: gitleaks, cargo, gh present.
Assumed: upstream pstack (cursor/plugins) playbooks installed in his Cursor; `setup-pstack` (upstream, not in his repos); `premflow` CLI on PATH (missing on box; `/premflow:init`); `pstack-models.mdc` (absent); `cargo machete`, `@xstate/test`; eval harness/scoreboard (to build in phase 1).
