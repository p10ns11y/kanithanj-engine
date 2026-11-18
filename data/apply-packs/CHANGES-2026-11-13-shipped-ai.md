# CV and pack changes — shipped products and production AI (13 Nov 2026)

Written after Conveo declined on 13 Nov 2026 (they wanted recent product shipped to real users, including AI and agent work in production). Meredith had asked on 12 Nov whether anyone can click and use his products (`<box>/ops/interview-prep/conveo-senior-product-engineer/DEBRIEF-2026-11-12.md`). Nothing was submitted. Nothing was pushed. Local only.

Preference on the CV: product engineer first, then fullstack, then agentic. Headline left as `Product Engineer, Agentic Systems`.

## Files

Backups were taken before any edit (`*.bak-20261113-shipped-ai`).

| Path | Change |
| --- | --- |
| `<box>/ops/kanithanj/previews/eval/[name]-[name]-CV.pdf` | Rebuilt 2-page typst + Charter CV (same format as the 26 Oct 2026 final). Also `cv.typ` and `fonts/`. Preview PNGs refreshed. |
| `<box>/ops/apply-packs/2026-10-30-daily/tandem-health-product-engineer/[name]-[name]-CV.pdf` | Same PDF copy (KSP-188). |
| `<box>/ops/apply-packs/2026-11-05-daily/supabase-swe-ai-tooling-infrastructure/[name]-[name]-CV.pdf` | Same PDF copy (KSP-205). |
| `<box>/ops/apply-packs/2026-10-30-daily/tandem-health-product-engineer/PACK.md` | Why-interested rewritten; upload line updated. |
| `<box>/ops/apply-packs/2026-11-05-daily/supabase-swe-ai-tooling-infrastructure/PACK.md` | Cover rewritten; counts updated; upload line updated. |
| `<box>/ops/apply-packs/CHANGES-2026-11-13-shipped-ai.md` | This log. |

The apply CV in daily packs is this typst PDF (the live file `roles.py` copies). I did not rewrite `~/.config/kanithanj.cv/cvdata.json` (de facto data SoT, still drifted: GraphQL is already there, proposales is not).

## CV changes and evidence

1. **Summary now says he has shipped live web products anyone can open, and that he runs agent systems in production on his own work.** Evidence: live HTTP 200 today (13 Nov 2026, Europe/Stockholm) for `https://proposales-planner-bench.vercel.app` (title “Planner bench”, composer visible with example prompts), `https://seiyul-alagi.vercel.app` (title “Thepulimaangani — Tamil Prosody Lab”), `https://captain.kingsparrow.space` and `/building` and `/qa`. Agent systems: see 4–6. No external user counts were added (none verified).

2. **Independent Work now leads with Products and creative, then Agentic systems.** Reason: Conveo’s gap and Meredith’s “can anyone click and use” question. Same typst layout (Charter, centred header, maroon section heads).

3. **Proposales planner bullet now states it is a live web app, that production has used xAI through the Vercel AI SDK to parse the brief, with a scripted fallback, and that it was built in four days (5–8 Oct 2026).** Evidence:
   - Live site HTTP 200 today; visible copy “What are you planning?” with example briefs (`/tmp/proposales.html` capture).
   - Production architecture: `<box>/ops/proposales/rename-work/repo/README.md` and `docs/ARCHITECTURE.md` (xAI via the Vercel AI SDK / `@ai-sdk/xai`; scripted fallback if the key is missing, the model errors, or the 40s timeout).
   - Production smokes on 8 Oct 2026, Europe/Stockholm: `<box>/ops/proposales/variety/smoke/prod-c83b68f/1-stripped/warm.json` (three runs, `planner: "model"`, median 6.41s) and `<box>/ops/proposales/variety/smoke/prod-182b6f4/3-file-once/smoke.json` (`planner: "model"` on composer submit). I did not re-invoke the model today, so the “has used” wording is tied to those recorded production runs plus the still-live site.
   - Four days: `<box>/ops/proposales/review-75/repo/notes/worklog.md` (“All four days”, chart 5–8 Oct 2026).

4. **kanithanj.ai is described as a desktop agent he runs for his own job hunt, with verified release dates, not as a public website with users.** Evidence: GitHub releases on `p10ns11y/collab-finder` — v1.0.0 published 19 Aug 2026 09:29 Europe/Stockholm (07:29Z), v1.2.0 on 22 Oct 2026 23:52 Europe/Stockholm (21:52Z). `https://github.com/p10ns11y/collab-finder` HTTP 200 today. `https://kanithanj.ai` did not open today (TLS unexpected EOF; `http://kanithanj.ai` returned 500), so the CV does not offer that hostname as a clickable live product. The product name stays; the link is the public repo.

5. **ensembly is described as an operator kernel he runs, not as a product with external users.** Evidence: `https://github.com/thecuriousts/ensembly` HTTP 200 today; wording matches the previous CV plus the honest “I run” framing.

6. **Plugin and skill counts updated: 25 plugins in the public marketplace; 49 skills in the public repo; 41 listed on skills.sh.** Evidence, checked 13 Nov 2026: `.grok-plugin/marketplace.json` on `p10ns11y/plugins` lists 25 plugin names (was 23 when measured 23 Oct 2026 in `2026-10-23-cv-independent-v4/CLAIMS.md`). Git trees API on `p10ns11y/skills` HEAD: 49 top-level `*/SKILL.md`. Live `https://skills.sh/p10ns11y/skills` (HTTP 200) describes “41 agent skills”. The CV states all three figures so it does not claim 49 on skills.sh.

7. **GraphQL added to the Backend and data skill line (after Node.js).** Evidence: owner-confirmed 12 Nov 2026 (`<box>/ops/kanithanj/shortlist-fit-20261110-1811/GRAPHQL-UPDATE.md` and `cv-claims.md` row “GraphQL: has built with GraphQL”). Already present in `~/.config/kanithanj.cv/cvdata.json` under `technologies.Backend`. No GraphQL project bullet was added: a prior public-graph review found no `graphql` dependency in public `package.json` files, only a GitHub GraphQL API client query in devprofile, which is not treated here as a product-stack claim.

8. **thepulimaangani, Adaptate/imm, and participatory-mesh kept, with live URLs verified where they are public.** `https://seiyul-alagi.vercel.app` and `https://github.com/p10ns11y/thepulimaangani` HTTP 200 today. `@adaptate/core` is live on the npm registry (latest 2.2.2, created 6 Nov 2024, modified 15 May 2026); `npmjs.com` HTML returned 403 from this box (same as earlier lychee notes), so the package URL stays but was confirmed via the registry, not the website. Mesh GitHub HTTP 200; it is described as a private mesh, not a public user product.

9. **devprofile / Q&A is already in the header and the Building-in-public link; no extra bullet (it overflowed the page).** Live Q&A at `https://captain.kingsparrow.space/qa` (HTTP 200, title “Q&A”, copy “Ask me about my work / Real answers from my experience”). I did not claim “answers only from what I have written” — the live page does not state that filter in those words.

10. **Experience, certifications, publications, and education text unchanged** except layout wrapping so long education lines do not collide with dates. Cilium AI/ML Security · Mar 2026 kept. DOI links kept; see unverified below.

11. **No phone number is on the CV text.** The 26 Oct typst PDF had been the source of truth for applications; typst source for that build had been missing and was reconstructed from the PDF (Charter, metadata, layout) plus the JSON Resume attached inside the old PDF. The new typst source is `cv.typ`. The new PDF does not attach that JSON (the old attachment included a private contact field that must not appear on the CV).

## Pack changes

- **Tandem (KSP-188) why-interested:** now leads with clickable products (Proposales planner, thepulimaangani) and kanithanj as an agent he runs for his own hunt, then Oneflow product and integration work. The Python production-grade gap decision is unchanged: apply anyway, with the existing honest gap note. The why-interested draft is longer (~250 words); trim on the Ashby short-text field if it overflows.
- **Supabase AI Tooling (KSP-205) cover:** now leads with production agent tooling (kanithanj, ensembly, updated plugin/skill counts) and the live AI-assisted planner, then Oneflow. Phone still must be typed from the vault on the form, never from this pack or the CV.

## Strongest shipped-with-AI proof lines used

1. Proposales planner is live today and, in recorded production smokes on 8 Oct 2026, parsed briefs with the model path (`planner: "model"`) via the Vercel AI SDK / xAI, with a scripted fallback in the architecture.
2. kanithanj.ai is a shipped desktop agent (1.0.0 on 19 Aug 2026, 1.2.0 on 22 Oct 2026) that he runs for his own job hunt, with typed gates before model calls and HITL only for CV changes, spend and posts.
3. ensembly is a Rust + MCP operator kernel he runs so coding agents propose and a single-writer ledger authorizes.
4. 25 public agent plugins and a public skills library (49 in the repo, 41 listed on skills.sh today).
5. thepulimaangani is a live, clickable classical-ML product in the browser (Rust/WASM). Not generative AI; included because Meredith was shown it and because it answers “can anyone click and use this”.

Oneflow integrations used by paying customers remain in the pack answers only (already in the previous drafts). No new user metrics were added.

## Live URL check (13 Nov 2026, Europe/Stockholm)

Opened (HTTP 200): captain.kingsparrow.space, /building, /qa; github.com/p10ns11y and the cited repos (collab-finder, ensembly, participatory-mesh, plugins, adaptate, imm, proposales-planner-bench, thepulimaangani, devprofile); proposales-planner-bench.vercel.app; seiyul-alagi.vercel.app; skills.sh/p10ns11y/skills; [profile-url]; x.com/[name].

Did not open from this box, with how it was handled:

- `kanithanj.ai` — TLS failure / HTTP 500. Not cited as a live clickable site.
- `npmjs.com/package/@adaptate/core` — HTML 403; npm registry 200 for `@adaptate/core@2.2.2`. Link kept.
- `doi.org/10.1155/2017/6562915` — resolver 302 to Hindawi, journal page 403.
- `doi.org/10.1109/CloudCom.2015.90` — resolver 302 to IEEE, page 500. Existing publication claims and DOI URLs kept; the papers themselves were not re-read today.

## Could not verify

- External end-users or usage metrics for any independent project (no analytics or user logs found that I would be willing to cite). The CV and packs say what is live and usable, or what he himself runs.
- Whether the xAI model path is still armed on proposales production today (not re-invoked, to avoid spending his key).
- Whether production planner search is hitting the live Proposales API or falling back to fixtures today (architecture supports both; older smokes talked to `/v3/proposal-search`).
- A specific product or repo where GraphQL was used, beyond his 12 Nov confirmation and the cvdata skill list.
- The typst 0.15.1 source file from 26 Oct 18:52 Europe/Stockholm (only the PDF remained). This rebuild uses typst 0.13.1 and Charter, matching the visual format; tagged-PDF behaviour may differ slightly.

## Ready to submit?

Ready for him to review and submit. I did not submit and did not push.

Before he presses Submit:

- Read the new CV and both paste-ready answers.
- Tandem: the why-interested field is short-text — trim if the form rejects the length. The production-grade Python gap is still a known stretch.
- Supabase: type the phone from the vault ATS contact himself; it is not on the CV or in the pack.
- Do not claim external users in any extra form box.
