# Modal: Member of Technical Staff, SDK (Stockholm, in person)
- Link: https://jobs.ashbyhq.com/modal/a65dfb39-8d01-477f-88b6-738395a4f878
- Posted: 2026-10-07 (Ashby publishedAt). Re-checked open on the Ashby job-board API Sun 18 Oct 2026 ~13:30 Stockholm.
- Comp on posting: $150K–$350K plus equity.
- Score: 64 (rubric estimate from 17 Oct, hand-scored, not app output). CoS note 18 Oct: the library and SDK evidence below looks stronger than 64 suggests; re-score if collab-finder runs it.
- Drafted by Chief of Staff, 18 Oct 2026. Nothing submitted. He submits.

## Why this role
- The team's stated work is "developer and agent experience of our SDK and CLI". That's the same line as the agent-tooling he has built since Dec 2024 (plugins marketplace, ensembly-mcp, collab-finder's approval loop).
- In person in Stockholm, so no location risk (unlike Pleo, which doesn't list Sweden).
- Modal is growing fast (posting: $1B+ run rate, $750M Series D in Oct 2026), so likely more than one SDK seat over time.

## Requirement by requirement (all facts from the LinkedIn draft of 16 Oct and CV)
| Requirement | Evidence | Strength |
|---|---|---|
| 5+ years of Python, JS or Go code used by other developers | JavaScript/TypeScript since 2016 (Weavler, then Oneflow 2017–2024). Open-sourced `babel-plugin-react-intl-messages-generator` on npm (Jan 2017); react-boilerplate PR #1355 merged Dec 2016; Zod PR #1702 merged Dec 2022; `adaptate` npm packages (`@adaptate/core`, `@adaptate/utils`); helped stabilise Oneflow's Public API that third-party integrations depend on | Strong |
| Code-as-product sense, developer ergonomics | Zod-based runtime validation library at Oneflow whose inferred types gave the team typed business data; JS-to-TypeScript migration script that kept git history (saved 200+ hours, type errors down ~70%) | Strong |
| Async and concurrency | Node services, multi-client CRM integrations (HubSpot, SuperOffice) in Python and React, Public API work | Medium: true but not headline. Be ready with one concrete retry/rate-limit or race-condition story |
| Customer empathy, working directly with users | Co-founded Oneflow's integration team, worked with CRM partners and Teamtailor connectors | Medium-strong |
| On-call | Unknown from sources | **He answers** |
| In person in New York or Stockholm | Lives in Stockholm | Strong |
| Plus: built dev tools or SDKs | `plugins` (agent plugin marketplace for Grok Build, Claude Code, Cursor), ensembly-mcp (MCP server), `adaptate` | Strong |
| Plus: open-source maintenance | adaptate, plugins (MIT), the Babel plugin | Medium-strong |
| Plus: agentic development workflows | Daily work with coding agents and his own agent fleet; collab-finder agent-proposes, human-approves loop | Strong |
| Plus: data/ML/AI tools | Agent and LLM tooling; Python is lighter than JS | Medium |

## Gaps and how to handle them
- Modal's SDK is Python-first. His Python is real (Oneflow CRM integrations) but not his strongest language. Lead with JS/TS library work; say plainly he's comfortable in Python.
- Career break since Dec 2024: same honest wording as the other packs.
- On-call and incident response: only he knows his Oneflow history here.

## Cover note (≤150 words)
Modal's SDK team works on developer and agent experience, and that is what I have been building since late 2024. I maintain `adaptate`, a small set of npm packages for per-consumer schemas, and an agent plugin marketplace for Grok Build, Claude Code and Cursor. I also built ensembly-mcp, an MCP server agents call directly.

Before that I spent nearly eight years at Oneflow, from JavaScript developer to engineering team lead. I helped stabilise the Public API that third-party integrations rely on, built CRM integrations in Python and React, and wrote a Zod-based validation library whose types the whole team used. My first open-source library, a Babel plugin, went on npm in 2017.

Since December 2024 I have taken a career break for family-care reasons while building in public. I live in Stockholm and can be in the office from day one.

## ATS answers
- Work authorisation: Swedish citizen, authorised to work in the EU. No sponsorship needed.
- Location: Stockholm, Sweden; can work in person at the Stockholm office.
- Notice period / start: available now.
- Employment gap: since Dec 2024, a career break for personal and family-care reasons, while building in public (GitHub p10ns11y).
- Links: GitHub https://github.com/p10ns11y · LinkedIn [profile-url] · CV site https://[name]-[name]-cv.vercel.app
- Languages: English (proficient), Swedish (basic).
- Salary expectation: he fills this in.
- On-call experience: he fills this in.
- CV: `cv-base.pdf` in this folder (same base CV as the Resend and Legora packs).

## Two questions only he can answer (5 min)
1. Did he take part in on-call or production incidents at Oneflow? One line is enough.
2. One async/concurrency story to keep ready (for example retries, rate limits or a race in the CRM sync).
