# CLAIMS — Independent Work v2 (23 Oct 2026)
Measured 23 Oct 2026, 13:40–13:50 CEST (Europe/Stockholm) with gh CLI (logged in as p10ns11y), npm registry and curl. Commit counts = default branch, `commits?per_page=1` last-page link. Merged PRs = `gh pr list --state merged -L 1000`. Raw output: evidence/metrics-raw.tsv, evidence/readme-*.md, evidence/ensembly-tree.txt.

| # | Claim | Source / evidence |
|---|---|---|
| 1 | kanithanj.ai releases 1.0.0 (19 Aug 2026) … 1.2.0 (22 Oct 2026) | `gh release list -R p10ns11y/collab-finder`: v1.0.0 2026-08-19T07:29Z, v1.1.0 2026-09-08T19:38Z, v1.2.0 2026-10-22T21:52Z (= 23:52 CEST 22 Oct) |
| 2 | Tauri + Rust app, ranks roles by fit, application packs, SQLite ledger | Repo description + README (verified in 21 Oct INTERIM-FACTCHECK #2) |
| 3 | collab-finder 279 commits, 94 merged PRs | gh (up from 276/91 on 21 Oct) |
| 4 | ensembly: Rust control + memory layer; propose → authorize/claim/complete; one SQLite ledger; pulse-pack memory sync | thecuriousts/ensembly README ("Bots and harnesses propose. ensembly authorizes, claims, and completes… One SQLite writer owns the ledger… Pulse-pack syncs memory"); "under Grok and Cursor" from /building page |
| 5 | ensembly MCP server | files crates/ensembly-agents/src/mcp_server.rs and src/bin/ensembly_mcp.rs |
| 6 | ensembly 3 crates, 100 Rust tests, 72 commits, 22 merged PRs | crates/ensembly-{agents,kernel,memory}; 100 = static count of `#[test]` across all .rs files (not a test run); commits/PRs via gh; contributors: p10ns11y 71 |
| 7 | participatory-mesh: Elixir/OTP CommandFabric, deny-by-default allowlist, audit always | README ("Deny-by-default CommandFabric allowlist with audit always"); primary language Elixir. Commits authored as "Steward" (2 publish commits) — no numbers claimed |
| 8 | 23 agent plugins for Grok, Claude Code, Cursor | .grok-plugin/marketplace.json `.plugins` length 23; manifests for all three |
| 9 | plugins 187 commits, 62 merged PRs | gh |
| 10 | 49 agent skills on skills.sh | p10ns11y/skills: 49 top-level `*/SKILL.md` (59 incl. nested); https://www.skills.sh/p10ns11y/skills HTTP 200 |
| 11 | agent-prompt-tuning-lab v0.3, transcripts → datasets, skills, rules | releases v0.1–v0.3 (latest v0.3, 2026-06-03); README |
| 12 | elomaxz: Elm-style MVU in C, tagged messages, pure update, Cmd/Effect | README; 14 commits all p10ns11y |
| 13 | premflow built on elomaxz, 40 commits | premflow README ("elomaxz MVU library is fetched automatically"); gh 40 commits |
| 14 | packedbox native CLI on elomaxz; merges shellyxz.sh + arch-machine; Arch/Debian/Ubuntu | packedbox README |
| 15 | arch-machine Rust control plane, v1.0 release, 43 merged PRs | primary language Rust, tools/archy; release v1.0 2026-05-30; gh. (Earlier draft said "scheduled CI passing": last 3 runs success, dropped from final text) |
| 16 | shellyxz.sh 118 commits, portable multi-shell kernel | gh; repo description / /building |
| 17 | Adaptate on npm, 3 packages, v2.2.2; Zod; per-consumer required fields; OpenAPI | `npm view @adaptate/core version` = 2.2.2, `@adaptate/utils` 2.2.2, `adaptate` exists; README; 171 commits, 33 merged PRs (gh) |
| 18 | imm v1, never runs package code, reached files hashed and audited | README (verified 21 Oct #13); "Designed", not "shipped" |
| 19 | Proposales planner: 6–9 Oct, 58 commits, 43 PRs, 27 issues, 39 deploys, 359 Vitest + 31 Playwright | Carried from 21 Oct CLAIMS #4–7 (gh + full test run at b4092e7); live URL HTTP 200 today |
| 20 | thepulimaangani Rust→WASM + React, no backend, 50 merged PRs, live | gh 50 merged; https://seiyul-alagi.vercel.app HTTP 200 |
| 21 | Portfolio site: 416 commits, 102 merged PRs, 122 production deploys | p10ns11y/devprofile via gh; deployments?environment=Production paginated = 122 (deploy statuses not checked, so "successful" NOT claimed); https://captain.kingsparrow.space 200 |
| 22 | prototype-it-to-explain-itself: char-level LSTM, minimal ReAct agent | README + /building; workers.dev URL HTTP 200 |
| 23 | Oneflow titles: Team Lead Oct 2021–Dec 2022, Senior SE Jan 2023–Dec 2024 | cvdata.json; confirmed by [name] 23 Oct |

## Not claimed (could not verify or left out)
- Adaptate downloads (180/month = 122 @adaptate/core + 58 adaptate, 19 Sep–18 Oct): verified but omitted as a weak number.
- ensembly CI: last 3 runs **failed**, so no "CI green" claim; the 100 tests are a static count, not a passing run.
- participatory-mesh activity numbers (only 2 publish commits by "Steward"; source developed in the private mesh repo).
- ensembly-mcp as a separate repo: doesn't exist; it's a binary inside ensembly.
- shelf-life (writing): not added.
- LinkedIn URL: not in cvdata, left out of the header.
