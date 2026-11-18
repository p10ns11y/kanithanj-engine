# CLAIMS — CV Independent work rewrite (DRAFT) — input for independent fact-check

Status: DRAFT; not yet reviewed. The independent review (Claude Code on mac-mini, run by Steward) checks every row.
Measured 21 Oct 2026, 23:29–23:35 Europe/Stockholm (CEST). All times below are Europe/Stockholm.
PDFs under review: cv-elevenlabs-modal-SI.pdf, cv-elevenlabs-modal-AI.pdf, cv-legora-SI.pdf, cv-legora-AI.pdf (SI and AI files differ only in 3 wording spots, see OPEN-QUESTIONS.md).
The private kanithanj repo is NOT in the CV; see PRIVATE-CLAIMS.md.

| # | Claim (as printed) | In | Evidence | How to verify |
|---|---|---|---|---|
| 0 | github.com/p10ns11y/collab-finder is public | all | `gh repo view p10ns11y/collab-finder --json visibility` = PUBLIC (21 Oct 23:45 CEST); releases, 276 commits and 91 merged PRs below are all from this repo | Same command |
| 1 | kanithanj.ai 1.0.0 (19 Aug 2026) and 1.1.0 (8 Sep) | all | https://github.com/p10ns11y/collab-finder/releases — v1.0.0 2026-08-19 09:29, v1.1.0 2026-09-08 21:38 | Releases page |
| 2 | Tauri + Rust desktop app with fit scoring, ranks roles, prepares application packs, local SQLite ledger | all | Repo description "Tauri heading cockpit: live fit/prep, SQLite ledger"; model routing in `src-tauri/src/llm_route.rs`, `src-tauri/src/local_grok.rs` | Read README + those files; no model-computed score claimed (interim fact-check) |
| 3 | 276 commits, 91 merged PRs | all | gh API, default branch | `gh api repos/p10ns11y/collab-finder/commits?per_page=1 -i` (last page); `gh pr list -R p10ns11y/collab-finder --state merged -L 500 --json number -q length` |
| 4 | Planner built over 6–9 Oct 2026 | all | https://github.com/p10ns11y/proposales-planner-bench — see window table below | gh commits/PRs/deployments |
| 5 | 58 commits, 43 merged PRs, 39 successful production deploys on Vercel | all | gh API; Production deployments 39, latest status `success` on all 39 (99 Preview not counted) | `gh pr list --state merged`, `gh api repos/p10ns11y/proposales-planner-bench/deployments?environment=Production` + `/statuses` |
| 5b | 27 issues closed (6–9 Oct 2026) | all | gh API closedAt: 27 closed issues all-time; 27 inside 6 Oct 00:00 – 9 Oct 23:59 Stockholm. First close 2026-10-07 23:50:31, last 2026-10-08 17:10:26 (Europe/Stockholm). Window count = all-time count, so 27 stands | `gh issue list -R p10ns11y/proposales-planner-bench --state closed -L 200 --json closedAt` |
| 6 | 359 Vitest and 31 Playwright tests passing (21 Oct 2026) | all | Run at main HEAD b4092e774097ede1fe1a9e5a0a75d536fc78a8d9 on 21 Oct 2026: Vitest 23:31 CEST, 37 files, 359/359 passed, exit 0; Playwright 23:33 CEST, chromium, 31/31 passed in 1.6 min, exit 0, after `next build`. Node 22.23.4 (repo requires >=22.22; on Node 20 the Vitest workers fail to start) | Clone at b4092e7, `pnpm i --frozen-lockfile`, `pnpm test`, `pnpm build && pnpm e2e` on Node 22 |
| 7 | Live at proposales-planner-bench.vercel.app | all | https://proposales-planner-bench.vercel.app | Open |
| 8 | p10ns11y/plugins: 23 agent plugins for Grok, Claude Code and Cursor | all | https://github.com/p10ns11y/plugins — 23 plugins in the manifests, 24 plugin folders (corrected from 25 by interim fact-check); `.grok-plugin`, `.claude-plugin`, `.cursor-plugin` manifests | List repo root |
| 9 | Named: mission map, pulse memory, trust stack, pstack, tstack | all | dirs `mission-map`, `pulse-memory`, `trust-stack`, `pstack-map`, `tstack` | List repo root |
| 10 | plugins: 184 commits, 59 merged PRs | all | gh API | as #3 |
| 11 | imm: Rust installer, copies a package without running it, keeps only reached files, hash + audit, v1 | all | https://github.com/p10ns11y/imm README ("does not run package code", "a hash, an audit", "v1 is the fixture slice") | Read README |
| 12a | PROJECTS column: thepulimaangani "(live site)" (was "live demo", changed per Fleet Desk) | all | https://seiyul-alagi.vercel.app/ | Open |
| 12 | Rust Tamil-metre parser → WASM + React UI, no backend; 50 merged PRs; live | all | https://github.com/p10ns11y/thepulimaangani (50 merged PRs); https://seiyul-alagi.vercel.app/ | Open site; gh PR count |
| 13 | Gap line "Since December 2024: a career break for personal and family-care reasons, while building in public." | all | Wording he supplied; start date from prior CV | — |

## Planner window (Europe/Stockholm)

| Metric | All-time count | First | Last | Strictly 5–8 Oct (5 Oct 00:00 – 8 Oct 23:59) |
|---|---|---|---|---|
| Commits (committer = author date) | 58 | 2026-10-06 00:00:16 | 2026-10-08 23:55:21 | 58 |
| Merged PRs (mergedAt) | 43 | 2026-10-06 15:38:41 | 2026-10-09 00:26:09 | 42 |
| Production deploys (created_at) | 39 | 2026-10-07 14:33:34 | 2026-10-08 23:55:57 | 39 |

One PR merged at 00:26 on 9 Oct, after the 5–8 Oct window, so the CV states the real range "6–9 Oct 2026" and uses the all-time counts. It no longer says "in 3 days".

## Not in the CV (pending or dropped)

| Item | Status | Why |
|---|---|---|
| collab-finder PR #85: 231 library tests over 5 runs, cargo-mutants 0/180 surviving | **Pending re-run at 12d5cbc (measured at e83dddb).** Removed from the CV until Steward re-runs it | e83dddb is inside #85; #85's final head is 12d5cbc. https://github.com/p10ns11y/collab-finder/pull/85 |
| kanithanj (private) | Moved to PRIVATE-CLAIMS.md | No public link |
| Planner "48 commits / 32 PRs / 5–8 Oct" | Corrected to 58 / 43 / 6–9 Oct | gh recount |
| Planner "240 Vitest + 25 Playwright" | Corrected to 359 / 31 passing (run) | Earlier static count was 315 / 31 |
| Planner "30 production deploys" | Corrected to 39 | Deployments API |
| "p10ns11y/proposales: 19 issues in 6 PRs, handover" | Dropped | The name redirects to proposales-planner-bench; not verifiable |
| ensembly-mcp | Dropped | No repo found |
| collab-finder approval loop | Dropped | No clear public evidence |
| "bend laws" | Dropped | No such plugin dir (nearest: `uncertainty-laws`) |
| Fleet and mesh tooling | Dropped | Mesh repo private; outcomes only per Fleet Desk; no public measured outcome |

## #85 re-run at 12d5cbc (Steward, 22 Oct 00:12 CEST)
- 231 lib tests passed in all 5 runs (2 ignored), but 13 fail on a fresh public clone because the testdata is gitignored, so this is not reproducible from the public repo.
- Mutants: 174 of 185 caught (3 missed in product_lane.rs, 3 timed out, 5 unviable). "0/180" is withdrawn.
- Decision: both stay out of the CV until the 3 missed mutants are fixed and the fixtures are public. Report: <box>/ops/kanithanj/cv-claims/cf85-rerun-12d5cbc.md
