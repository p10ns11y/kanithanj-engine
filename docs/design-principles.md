# Design principles

Ten principles from kepano, after Dieter Rams. Each has one test for Kanithanj.

| # | Principle | Kanithanj test |
|---|---|---|
| 1 | Challenges the status quo | Removes a step a job board makes you do. |
| 2 | Useful | Ends with a real next action: apply, follow up or skip. |
| 3 | Elegant | One screen or one command per step; no extra modes. |
| 4 | Intuitive | Every command and key explains itself in `--help` or on screen. |
| 5 | Cohesive | Same words in CLI, Today page and docs (today, prepare, submitted). |
| 6 | Honest | Never claims to submit; unknowns say Unknown; defaults shown as they are. |
| 7 | Timeless | Plain files and JSON lines you can read without the app. |
| 8 | Thorough | Empty states and errors say what to do next. |
| 9 | Sustainable | Local only, no tracking, no pressure to apply more. |
| 10 | As little design as possible | Delete before adding. |

```mermaid
flowchart LR
  A[Change] --> B{Useful and honest?}
  B -- no --> X[Drop it]
  B -- yes --> C{Less to learn?}
  C -- no --> D[Simplify]
  D --> C
  C -- yes --> E{Same words everywhere?}
  E -- no --> D
  E -- yes --> F[Ship with a test]
  classDef go fill:#d9f2e3,stroke:#2e7d4f,color:#123;
  classDef stop fill:#f8d7da,stroke:#a33,color:#300;
  classDef ask fill:#e7eefc,stroke:#3a5fb0,color:#123;
  class F go
  class X stop
  class B,C,E ask
```

## First audit (1 Nov 2026)

| Principle | CLI help | Today page | Errors | Docs |
|---|---|---|---|---|
| Intuitive | Fixed: 7 commands had no help | Keys shown on screen | Unknown | README has no quick start |
| Honest | Fixed: wrong default home missing | "you press Submit" shown | Raw `path: status` fallback | Pass |
| Thorough | Fixed: `--home` unexplained | Empty state Unknown | Unknown | Pass |
| Cohesive | Fixed: ticket ids in help | Pass | Unknown | Pass |

Locked by `crates/cli/tests/help_text.rs`.
