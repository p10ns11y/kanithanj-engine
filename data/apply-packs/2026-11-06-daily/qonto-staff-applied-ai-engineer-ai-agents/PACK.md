# Qonto - Staff Software Engineer, AI Agents (Staff Applied AI Engineer, Backend; Anti-Financial Crime)
Apply: https://jobs.ashbyhq.com/qonto/b1d8d47e-6fef-48ab-90fe-445354f3d2cd/application
Location: Remote within France, Germany, Spain or Italy (listed Paris) | Lane: EU-remote | Source: Ashby (company board)
Open evidence: open via posting_check.py (ashby): posting-api 200: job listed, publishedAt=2026-10-27T09:41:47.932+00:00; checked 2026-11-06T06:37:08Z (UTC); apply URL HTTP 200 (6 Nov ~07:40 Stockholm, CET)
Visa / relocation: No visa needed (EU citizen), BUT hiring locations are France/Germany/Spain/Italy only; Sweden not listed. Relocation flag: you would need to be based in one of those four, or ask whether Sweden is possible.
Not submitted: you approve and press Submit. Local only, never git. Contact details: from vault: ATS contact (never typed into this file).
Upload: [name]-[name]-CV.pdf (final CV, this folder). No phone on CV.

Why it fits: Agentic tools and AI workflows in production for Anti-Financial Crime (AFC) investigators: tool orchestration, structured outputs, evaluation, observability, fallbacks and human review. Listing says language-agnostic ("transferable production principles matter more than expertise in a specific language"). Near-literal match to typed gates + human-in-the-loop (HITL) work.

## Company note and scam-risk audit
Qonto (Paris, founded 2016): European business neobank for SMEs and freelancers (accounts, cards, invoicing, bookkeeping); revenue from subscription plans and interchange. Licensed payment/credit institution in France. Well-known scale-up; no scam signals. Funding/financials not re-verified today.
Audit status: written in this pack and as an intended row in work/company-audits.append.jsonl. Not appended to the Ensembly audit store (store append is blocked; append intended, not applied).
- Apply domain: employer's own ATS board (no agency, no payment/ID/messenger ask in posting text).

## Your details
- Name / email / phone / LinkedIn: from vault: ATS contact
- GitHub: https://github.com/p10ns11y
- Website: https://captain.kingsparrow.space/building
- Location: Stockholm, Sweden (Swedish citizen: European Union (EU) work rights)
- Start date: Available now; can start within two weeks of an offer

## Form fields (* = required; read from the live form 6 Nov)
- Name (required) -> from vault: ATS contact
- Email (required) -> from vault: ATS contact
- Current company
- Current location
- Phone -> from vault: ATS contact
- Resume (required) -> [name]-[name]-CV.pdf
- Additional information
- Which location are you applying for?
- LinkedIn -> from vault: ATS contact
- GitHub
- Dribbble
- Other
- What leads you to apply to Qonto and to this specific role? What difference/impact do you think you'll be making? (required)
- Which of these languages are you most proficient in: Go, Ruby or Python? (required)
- Tell us about a backend system you built where AI was doing real work in production. What would you do differently today?
- What working arrangement are you ideally looking for? (we will discuss it during the hiring process) [I’m looking for an onsite role with the possibility of working 2 days / week remotely / I’m looking for a 100% remote position & I am based in France, Germany
- Do you need a visa sponsorship to work in one of our locations? [Yes - I need a visa and I would like to relocate / Yes - I need a visa but I have already relocated to one of your locations / No - I already have a visa or a European nationality so I can reloca

## Paste-ready answers
- Which of these languages are you most proficient in: Go, Ruby or Python?*: Python (closest of the three; main production languages are TypeScript and Rust; say so in the text answer)
- What working arrangement are you ideally looking for?*: 100% remote option (confirm on form)
- Do you need a visa sponsorship to work in one of our locations?: No (EU citizen) - pick the "No" option

**What leads you to apply to Qonto and to this specific role?***
Your AFC role is about putting AI to real work in a regulated workflow, with evaluation, fallbacks and human review designed in. That is how I build. I spent almost eight years at Oneflow (2017-2024), as Engineering Team Lead from Oct 2021 to Dec 2022 and then Senior Software Engineer from Jan 2023 to Dec 2024; there I cut continuous integration (CI) build times by 40%, introduced TypeScript into a mixed FlowType and JavaScript codebase (200+ hours saved, 70% fewer type-related errors), founded the Integration Team (HubSpot, SuperOffice and Teamtailor connectors used by paying customers) and led the rewrite of the end-to-end test suite in Playwright. Since December 2024 I have built agent tooling end to end: kanithanj.ai, a local-first desktop agent for my own job hunt where typed Rust gates (fit, cost, rate) make rule-based decisions before any model call, and a human-in-the-loop (HITL) step approves only CV changes, spend and posts; ensembly, a Rust and Model Context Protocol (MCP) kernel where coding agents (Grok, Cursor) propose work and one single-writer SQLite ledger authorizes, claims and completes it, so agents never collide; and 23 plugins and 49 skills for coding agents (Grok Build, Claude Code, Cursor), public at github.com/p10ns11y/plugins. In kanithanj every model call sits behind typed rule-based gates and a human approves the risky steps; I would bring the same discipline to investigator tooling so lead time drops without losing trust.

**Tell us about a backend system you built where AI was doing real work in production. What would you do differently today?**
ensembly: a Rust and Model Context Protocol (MCP) kernel where coding agents propose work and one single-writer SQLite ledger authorizes, claims and completes it. Agents do real work (code changes, reviews) but cannot collide or self-approve. Today I would add evaluation and acceptance-rate metrics from day one, not after the first incidents, and make every agent action replayable from the ledger.

## Decisions for you
- Relocation: be based in FR/DE/ES/IT, or ask if Sweden-remote is possible?
- Staff level: you are applying above your last title (Senior); fine per listing scope, your call.
- Phone, if required: type it yourself from vault: ATS contact.

## Sources
- https://jobs.ashbyhq.com/qonto/b1d8d47e-6fef-48ab-90fe-445354f3d2cd

Mirror: Linear KSP-231 | Trello https://trello.com/c/fg6nVtl9
Record: key Qonto|Staff Software Engineer, AI Agents (Staff Applied AI Engineer, Backend; Anti-Financial Crime)|packed; event 2026-11-06T07:45+01:00; provenance Kanithanj Desk daily packs; stage packed (intended), not applied.
