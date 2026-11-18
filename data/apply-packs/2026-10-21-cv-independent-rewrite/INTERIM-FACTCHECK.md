# INTERIM FACT-CHECK: Independent work section (all 4 PDFs)
Fresh first-pass reviewer, not the author. Run 21 Oct 2026, 23:38–23:45 Europe/Stockholm (CEST). Times are CEST unless marked Z.
NOT the strict mac-mini review. PDFs untouched. Text via `pdftotext`. All 4 PDFs carry the same Independent-work claims; only role grouping and SI/AI wording differ.

| # | CV line | Verdict | Evidence (independent) |
|---|---|---|---|
| 1 | kanithanj.ai 1.0.0 (19 Aug 2026), 1.1.0 (8 Sep) | verified | `gh release list -R p10ns11y/collab-finder`: v1.0.0 2026-08-19T07:29Z (09:29 CEST), v1.1.0 2026-09-08T19:38Z (21:38 CEST). Repo is public. |
| 2 | Tauri + Rust desktop app, ranks roles, prepares application packs, local SQLite ledger | verified | Repo description and README line 3: "hunt high-fit roles, prepare application packs, track pipeline in SQLite". `src-tauri/` present. |
| 3 | "SI fit scoring" / "AI fit scoring" | unverifiable (wording risk) | `fit_score` exists (`scripts/fit-calibration.mjs`, `src/core/domain/fit-calibration.ts`), and `src-tauri/src/llm_route.rs` routes to Grok/xAI. I found NO code showing that `fit_score` is produced by the model, so the score may be heuristic. Safer wording: "fit scoring", or "model-assisted fit and prep" only if the path is confirmed. "SI" is house jargon that screeners won't parse. The SI-vs-AI choice stays his. |
| 4 | 276 commits, 91 merged PRs (collab-finder) | verified | commits API last page = 276 (per_page=1); `gh pr list --state merged` = 91. |
| 5 | Planner built over 6–9 Oct 2026 | verified | First commit 2026-10-05T22:00:16Z = 6 Oct 00:00 CEST; last commit 8 Oct 23:55 CEST; last merge 2026-10-08T22:26Z = 9 Oct 00:26 CEST. The range is accurate (only one merge falls on 9 Oct). |
| 6 | 58 commits, 43 merged PRs, 27 issues closed | verified | commits 58; merged PRs 43; closed issues 27 (gh). Lifetime counts, and all fall inside the 6–9 Oct window. |
| 7 | 39 successful production deploys on Vercel | verified | `deployments?environment=Production` = 39, latest status `success` on all 39; created 7 Oct 14:33 to 8 Oct 23:55 CEST. |
| 8 | At HEAD, 359 Vitest and 31 Playwright tests pass | verified (re-run) | Fresh clone at HEAD b4092e7, Node 22.23.4: Vitest 37 files, 359/359 passed (23:40 CEST). `next build` then Playwright chromium: 31 passed (1.9 min). Note: on Node 20.19 only 307 tests run plus 6 errors, so the CV should state the Node 22 requirement in the claim record (not needed in the CV itself). |
| 9 | proposales-planner-bench.vercel.app live | verified | HTTP 200. |
| 10 | p10ns11y/plugins: **25** (SI) agent plugins for Grok, Claude Code and Cursor | **corrected → 23** | `.grok-plugin`, `.claude-plugin`, `.cursor-plugin` marketplace manifests each list 23 plugins. The repo root has 24 non-dot dirs besides docs/scripts; `flows` is not in any manifest. Use "23 agent plugins" (or "24 plugin folders"). 25 doesn't match any count I can find. The SI variants also say "25 SI agent plugins"; the AI variants say "25 agent plugins". |
| 11 | Named: mission map, pulse memory, trust stack, pstack, tstack | verified | Dirs `mission-map`, `pulse-memory`, `trust-stack`, `pstack-map`, `tstack`, all in the manifests. |
| 12 | plugins: 184 commits, 59 merged PRs | verified | commits last page 184; merged PRs 59. |
| 13 | imm: Rust installer, copies a package without running it, keeps only reached files, hash + audit record, v1 | verified (minor) | Public repo, Rust 99%. README: "copies it into a lock and does not run it", "copies out only the files that use reaches", "the reached files, a hash, an audit", "v1 is the fixture slice". Caveat: v1 is a fixture slice with 10 commits, 1 merged PR and no release tag, so "Designed" is the right verb. Don't upgrade it to "shipped". |
| 14 | Rust Tamil-metre parser → WASM, React UI, no backend | verified | README: Rust + wasm-pack + `wasm32-unknown-unknown`, Vite UI; languages Rust/TypeScript. "No backend" is consistent with a Vite static site; not exhaustively audited. |
| 15 | thepulimaangani: 50 merged PRs | verified | `gh pr list --state merged` = 50 (default branch `malar`). |
| 16 | live at seiyul-alagi.vercel.app | verified | HTTP 200, title "Thepulimaangani — Tamil Prosody Lab"; it's the repo's homepage field. |
| 17 | Projects sidebar: collab-finder 1.0.0 shipped 19 Aug 2026 | verified | As #1. |
| 18 | Gap line (career break since Dec 2024) | unverifiable | It's his own statement; no public source. |

## Private-data leak scan (all 4 PDFs)
- No hostnames (laptop-*, mac-mini), home paths (/home, /Users), private repo links or kanithanj (private) repo links found.
- Links present: github.com/p10ns11y, /collab-finder, /imm, and the two vercel.app sites. All 5 repos referenced (collab-finder, plugins, proposales-planner-bench, thepulimaangani, imm) are **public**.
- An email address (header contact line) is present; that's intended CV contact info, not a leak. No phone number found by pattern.

## Required fixes before the strict review
1. Plugins count: 25 → 23 (all 4 PDFs).
2. "SI/AI fit scoring": confirm whether fit_score comes from the model path; otherwise drop the SI/AI qualifier.
3. CLAIMS.md row 8 says "25 top-level plugin dirs"; I count 24 (23 in the manifests).
