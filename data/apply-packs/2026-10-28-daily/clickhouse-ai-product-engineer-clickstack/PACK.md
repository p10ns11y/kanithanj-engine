# ClickHouse - AI Product Engineer - ClickStack
Apply: https://jobs.ashbyhq.com/clickhouse/03b2433e-6a7b-4f79-a75e-c7371365d527/application
Location: Remote: UK / Canada / Germany / US / Netherlands | Lane: EU-remote | Posted: 2026-10-05 (Ashby publishedAt) | ATS: Ashby | Pay shown: not shown
Source: Ashby posting API (clickhouse board). Verified open 28 Oct 2026 ~07:40 Stockholm (CET): listed on the public board/API today and the apply page returned HTTP 200; form fields read from the live form schema where the ATS exposes one. Not submitted: you approve and press Submit. Local only, never git.
Upload: [name]-[name]-CV.pdf (final CV, headline 'Product Engineer, Agentic Systems'). No phone on CV.

Why it fits: Agents, skills and Model Context Protocol (MCP) servers on an observability platform, with evals, tracing and cost owned end to end: reads like his plugins/skills and MCP work.

## Company audit (scam-risk): **PASS**
Reused from the 2026-10-28 store audit (ClickHouse); posting re-checked 28 Oct.
- apply_domain: **pass**: this posting is live on the employer's official Ashby board (28 Oct: posting API listed and form schema read) | https://jobs.ashbyhq.com/clickhouse/03b2433e-6a7b-4f79-a75e-c7371365d527 https://api.ashbyhq.com/posting-api/job-board/clickhouse
- domain_age: **pass**: clickhouse.com registered 1999 | https://rdap.org/domain/clickhouse.com
- funding_ownership: **pass**: USD 400M Series D led by Dragoneer at USD 15B valuation (Jan 2026) | https://clickhouse.com/blog/clickhouse-raises-400-million-series-d-acquires-langfuse-launches-postgres https://www.reuters.com/technology/database-management-firm-clickhouse-valued-15-billion-amid-ai-boom-2026-01-16/
- headcount: **pass**: about 750 employees | https://pitchbook.com/profiles/company/265089-79
- reviews_news: **pass**: no layoffs found | https://jobs.ashbyhq.com/clickhouse/1176ec78-e10d-4acd-8af8-47406af929ee/application
- duplicate_ghost: **pass**: this posting: 2026-10-05 (Ashby publishedAt) | https://api.ashbyhq.com/posting-api/job-board/clickhouse
- payment_id_ask: **pass**: no payment, bank, ID or messenger request in posting text or live form fields (read 28 Oct)
- agency_repost: **pass**: own board | https://jobs.ashbyhq.com/clickhouse/1176ec78-e10d-4acd-8af8-47406af929ee/application

## Your details
- Name: [name] [name] (First: [name] / Last: [name])
- Email: [email]
- LinkedIn: [profile-url]
- GitHub: https://github.com/p10ns11y
- Website/portfolio: https://captain.kingsparrow.space/building
- Location: Stockholm, Sweden (Swedish citizen, so European Union (EU) work rights; no visa needed in the EU)
- Resume: [name]-[name]-CV.pdf (this folder)
- Start date: early January 2027

## Form fields (from the live form; * = required)
- Name*, Email*
- Resume*: [name]-[name]-CV.pdf
- Phone (opt): leave blank
- Cover Letter (opt file): skip
- LinkedIn Profile or GitHub*: https://github.com/p10ns11y
- Current location?*: Stockholm, Sweden
- Require sponsorship in your current location?*: No
- One agent failure mode you'd worry about (2-3 sentences)*: see draft
- Link to something relevant you've shipped (MCP server, agent repo, OSS, writeup)*: https://github.com/p10ns11y/plugins
- Built and deployed an agent to production? What broke first?*: see draft
- Consent to use of AI for evaluating candidacy*: Yes (approved standing answer)

## Paste-ready answers
Agent failure mode: An incident agent that answers confidently from the wrong slice of telemetry, for example the wrong time window or service, and then builds a plausible root-cause story on it. I would make every claim cite the exact query and time range it came from, have the agent check its query against the alert's scope before concluding, and treat 'not enough evidence' as a valid answer.

Agent in production / what broke first: Not at an employer; my agents run daily on my own work (job-hunt triage in kanithanj.ai, and coding agents coordinated through ensembly). What broke first was not the model but the coordination: two coding agents editing the same files and duplicating work. That is why I built ensembly, a Rust and Model Context Protocol (MCP) kernel where coding agents (Grok, Cursor) propose work and one single-writer SQLite ledger authorizes, claims and completes it, so agents never collide. The second was agents repeating the same mistake across sessions, which I fixed by writing reusable skills from the failures (23 plugins and 49 skills for coding agents (Grok Build, Claude Code, Cursor), public at github.com/p10ns11y/plugins).

## Decisions for you
- Country: listed countries are UK, Canada, Germany, US, Netherlands, not Sweden. Apply from Stockholm and ask, or relocate (Germany/Netherlands)? Draft: apply and say Stockholm.
- Second ClickHouse application (SQL Console submitted 27 Oct 23:07 CET): OK?
- Start date wording: drafts say early January 2027 (your current goal). Your approved 27 Oct standing answer says 'Available now; can start within two weeks of an offer'. Pick one wording for forms.
