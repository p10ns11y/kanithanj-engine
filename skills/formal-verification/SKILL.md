---
name: formal-verification
description: "Check the apply-batch invariants before changing the submit guard or the ledger record. Use when editing submit_guard, claim_attempt, check_not_duplicate, cmd_record, or specs/apply-batch."
---

# Apply-batch verification

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> claimed: Claim [in the approved set, not attempted, not recorded]
  claimed --> submitted: Submit
  claimed --> idle: Crash
  submitted --> idle: Record [one row]
  submitted --> idle: Crash
  idle --> idle: Resume [attempted or recorded, so no Submit]
```

OnlyApproved: a submit happens only for a role in the batch-approved set, including after a crash. Harm: an unapproved role is sent.

Idempotent: a crash and a later run never submit or record the same role twice. Harm: the same role is sent twice, or the ledger gains a second row.

The batch-approved set is the pack paths in `BATCH-APPROVED.md`. `r1` is on that list. `r2` is not. One role in the model is one posting identity in the guard: the posting id or canonical URL, also claimed with the normalized company. Two approved packs for the same posting share that role, including when the company name differs.

## Tool

TLA+ checked by TLC, because the question is the order of claim, submit, crash, resume, and record. TLC is `tla2tools.jar` v1.7.4, sha256 `936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88`.

Property tests sit on the functions TLC treats as one step. `admit_submit` is Python, so the replay check is `unittest` in `scripts/tests/test_submit_guard.py`. `check_not_duplicate` is Rust, so the replay check is `proptest` in `crates/autoapply/tests/ledger_idempotent.rs`.

Kani is not used. The Rust ledger decision was not changed.

Approach: create-formal-verification-skill. Credit: Lauren Tan / pstack MIT.

Read a TLC trace with the pstack `/statechart` skill. It turns an invariant violation into the shortest path in plain words, and it draws the passing machine. Its commands change between releases, so they are not copied here.

After a change that did not re-run this check, use `/maintain-formal-verification-skill`.

## Run

```sh
TLA2TOOLS_JAR=/path/to/tla2tools.jar bash specs/apply-batch/check.sh
python3 -m unittest discover -s scripts/tests -p 'test_submit_guard.py'
cargo test -p kanithanj-autoapply --test ledger_idempotent
```

`check.sh` must exit 0. It runs the passing model and three broken ones. A broken run that exits 0 means the check can no longer fail.

CI job `apply-invariants` runs `check.sh`. `cargo test --workspace` runs the proptest. The lab job runs the Python tests.

The passing run explores 6 distinct states, depth 4. Bounds: two roles, each submit count and record count at most 2. `CHECK_DEADLOCK FALSE` because a crash after a claim leaves the role idle on purpose.

## Coverage

| Check | Code | What one step is |
|---|---|---|
| Claim | `admit_submit` then `claim_attempt` in `scripts/apply_packs/submit_guard.py` | guard exits 0 only after the attempt file and `BATCH-ATTEMPTS/` are fsynced |
| Submit | the click that the guide allows only after that exit 0 | not a second click in the same exit |
| Crash | process death | memory is gone; `BATCH-ATTEMPTS/` and the ledger stay |
| Resume | the next `Claim` | exit non-zero, so no click |
| Record | `check_not_duplicate` then `append_submitted`, called from `cmd_record` in `crates/autoapply/src/main.rs` | one sequential record call |

Confirmed against commit `48a88c7e7b49acf61f5f75eeac0673f9e4fa2467`. Move that commit forward only after the model still matches the code at the new commit: same steps, same files, same functions. A change to those functions that is not yet in the model is a stale check, not a pass.

## When a check fails

A real bug is a path the code can take. A modeling error is a path the code cannot take (a step fused that the process can crash between, or a step the process never takes).

The three broken configs are the removed checks. They must keep failing.

- `ApplyBatch-unapproved.cfg` (`ApprovalCheck = FALSE`): Claim `r2`, Submit `r2`. An unapproved role was submitted. OnlyApproved fails in 3 states.
- `ApplyBatch-resume.cfg` (`AttemptCheck = FALSE`): Claim `r1`, Submit `r1`, Crash, Claim `r1`, Submit `r1`. The same role was submitted twice. Idempotent fails in 6 states.
- `ApplyBatch-ledger.cfg` (`LedgerCheck = FALSE`): Claim `r1`, Submit `r1`, Record `r1`, Record `r1`. The ledger row was written twice. Idempotent fails in 5 states.

If the passing config fails on one of these paths, the code lost that check. If it fails on a path the code cannot take, fix the model, not the code, and say so.

## Assumptions

A submit click happens only after the guard exits 0, and once for that exit. A non-zero exit is not followed by a click. Deleting `BATCH-ATTEMPTS/` is outside the model.

## Not proven

- `surfaces/auto-apply/ashby.mjs` live click. Its approved set is the signed manifest (`manifest::approved_entry`), not `BATCH-APPROVED.md`. The submit lock stops a second live click while the lock file remains. This model does not include that path.
- Two concurrent `record` calls that share one lock token. Each can pass `check_not_duplicate` before either appends. Sequential replay is the proven case.
- The external `ensembly apps append` binary.
- A person who submits after a non-zero guard exit.
- Network retries. There is no TypeScript apply or ingest client in this repo to put them on.
