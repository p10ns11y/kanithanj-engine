# PRIVATE-CLAIMS — kanithanj (private repo). Not in any CV PDF. For [name] to decide.

Link pending: public walkthrough clip or a public subset, his call. Do not link the repo or its CI runs.

| Claim (former CV wording) | Evidence (private) | Status |
|---|---|---|
| Local-first agent runtime: one Rust core serves the job-selection engine over MCP, AG-UI, ACP and A2A | Protocol modules and integration tests per protocol in the CLI crate | Verified in repo; private |
| Two-layer scoring reports its input coverage and marks unknowns instead of guessing | Selection doc + scoring tests | Verified in repo; private |
| 300+ automated tests | Static count at 9a3ce2b: 188 Rust + 118 lab = 306; lab run reported 328 passing | Partly verified (static); private |
| Mutation 97.5% (TypeScript UI) | Stryker 97.51% at 9a3ce2b (lab run; not re-run) | Reported; private |
| Mutation 96.5% (Rust core), 101 tests, CI green | Steward at 481fe0b; CI run success confirmed | Reported + CI confirmed; private |

Bullet to reinstate if he publishes a walkthrough or a subset (AI form; SI form swaps "agent" for "SI"):
"Building kanithanj, a local-first agent runtime: one Rust core serves the same job-selection engine over four agent protocols (MCP, AG-UI, ACP, A2A). Its two-layer scoring reports its input coverage and marks unknowns instead of guessing. 300+ automated tests; mutation score 97.5% on the TypeScript UI and 96.5% on the Rust core, CI green."
