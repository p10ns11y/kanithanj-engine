---- MODULE ApplyBatch ----
\* Claim: submit_guard.admit_submit then claim_attempt (scripts/apply_packs/submit_guard.py).
\* One role is one posting identity: the posting id or canonical URL, also claimed
\* with the normalized company. Two approved packs for the same posting share that role,
\* including when the company name differs.
\* Submit: the click that follows exit 0. Crash: that process dies. Resume is the next Claim.
\* Record: ledger::check_not_duplicate then append_submitted (crates/autoapply).
\* A missing ledger is outside this model: the guard refuses before Claim.
EXTENDS FiniteSets, Integers, TLC

Roles == {"r1", "r2"}
Approved == {"r1"}

CONSTANT ApprovalCheck, AttemptCheck, LedgerCheck

ASSUME ApprovalCheck \in BOOLEAN
ASSUME AttemptCheck \in BOOLEAN
ASSUME LedgerCheck \in BOOLEAN

VARIABLES phase, role, attempted, ledger, submits, records

vars == <<phase, role, attempted, ledger, submits, records>>

Init ==
  /\ phase = "idle"
  /\ role = "none"
  /\ attempted = {}
  /\ ledger = {}
  /\ submits = [r \in Roles |-> 0]
  /\ records = [r \in Roles |-> 0]

Claim ==
  /\ phase = "idle"
  /\ \E r \in Roles:
       /\ ApprovalCheck => r \in Approved
       /\ r \notin ledger
       /\ AttemptCheck => r \notin attempted
       /\ role' = r
       /\ phase' = "claimed"
       /\ attempted' = IF AttemptCheck THEN attempted \cup {r} ELSE attempted
  /\ UNCHANGED <<ledger, submits, records>>

Submit ==
  /\ phase = "claimed"
  /\ role \in Roles
  /\ submits' = [submits EXCEPT ![role] = @ + 1]
  /\ phase' = "submitted"
  /\ UNCHANGED <<role, attempted, ledger, records>>

Crash ==
  /\ phase \in {"claimed", "submitted"}
  /\ phase' = "idle"
  /\ UNCHANGED <<role, attempted, ledger, submits, records>>

Record ==
  /\ \E r \in Roles:
       /\ submits[r] >= 1
       /\ role' = r
       /\ phase' = "idle"
       /\ IF LedgerCheck /\ r \in ledger
            THEN UNCHANGED <<ledger, records>>
            ELSE /\ ledger' = ledger \cup {r}
                 /\ records' = [records EXCEPT ![r] = @ + 1]
  /\ UNCHANGED <<attempted, submits>>

Next == Claim \/ Submit \/ Crash \/ Record

OnlyApproved == \A r \in Roles: submits[r] > 0 => r \in Approved

Idempotent == \A r \in Roles: submits[r] <= 1 /\ records[r] <= 1

Bound == \A r \in Roles: submits[r] <= 2 /\ records[r] <= 2

====
