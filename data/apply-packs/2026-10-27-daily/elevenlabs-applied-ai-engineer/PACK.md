# ElevenLabs - Applied AI Engineer (internal agents)
Apply: https://jobs.ashbyhq.com/elevenlabs/b8a111fa-9fd5-44d0-97ed-8fd1280be4ef/application
Domain: elevenlabs.io
Location: Remote, anywhere in Europe (GMT/GMT+1) | Lane: EU-remote | Posted: 2026-10-21 (Ashby publishedAt) | ATS: Ashby | Pay shown: not shown
Source: Ashby posting API (elevenlabs board). Verified open 27 Oct 2026 ~07:45 Stockholm (CET): listed on the public board/API and the apply page returned HTTP 200; form fields read from the live form schema where the ATS exposes one. Not submitted: you approve and press Submit. Local only, never git.
Upload: [name]-[name]-CV.pdf (final, 2 pages, headline 'Product Engineer, Agentic Systems'). No phone on CV.

Why it fits: Building internal agents that run real business work, remote Europe: very close to his daily agent work. Python-leaning stack (he has Python).

## Company audit (scam-risk): **PASS**
Reused from the 26 Oct store audit (2026-10-26T23:30:12+01:00); posting freshness re-checked 27 Oct.
- apply_domain: **pass**: this posting is live on the employer's official Ashby board (checked 27 Oct via posting API and form schema) | https://jobs.ashbyhq.com/elevenlabs/b8a111fa-9fd5-44d0-97ed-8fd1280be4ef https://api.ashbyhq.com/posting-api/job-board/elevenlabs
- domain_age: **pass**: registered 2021-12-15 (RDAP/whois); site responds | https://www.whois.com/whois/elevenlabs.io
- funding_ownership: **pass**: VC-backed speech-AI company founded 2022 | https://en.wikipedia.org/wiki/ElevenLabs
- headcount: **pass**: 800+ staff (Oct 2026) | https://techfundingnews.com/elevenlabs-doubles-valuation-to-22b-with-300m-employee-tender-as-voice-ai-enters-agent-era/
- reviews_news: **pass**: Glassdoor 4.1/5; no layoffs/scam reports | https://www.glassdoor.co.uk/Overview/Working-at-ElevenLabs-EI_IE9081894.11,21.htm
- duplicate_ghost: **pass**: this posting: 2026-10-21 (Ashby publishedAt) | https://api.ashbyhq.com/posting-api/job-board/elevenlabs
- payment_id_ask: **pass**: no payment, bank, ID or messenger request in posting text or the live form fields (read 27 Oct)
- agency_repost: **pass**: employer's own board/site, not an agency repost | https://api.ashbyhq.com/posting-api/job-board/elevenlabs

## Your details
- Name: [name] [name] (First: [name] / Last: [name])
- Email: [email]
- LinkedIn: [profile-url]
- GitHub: https://github.com/p10ns11y
- Website/portfolio: https://captain.kingsparrow.space/building
- Location: Stockholm, Sweden (Swedish citizen, so European Union (EU) work rights; no visa needed in the EU)
- Resume: [name]-[name]-CV.pdf (this folder)
- Start date: early January 2027

## Form fields (from the live form)
- Name*
- Email*
- Location*: Stockholm, Sweden
- Resume*: [name]-[name]-CV.pdf
- GitHub profile*: https://github.com/p10ns11y
- LinkedIn profile*: [profile-url]
- Agent/LLM system you shipped and how you evaluated it (opt): see draft
- Automation/agent from prototype to production incl. credentials and failures (opt): see draft
- Project with non-engineering stakeholders (opt): see draft
- Most impactful thing you built, your contribution (opt): see draft

## Paste-ready answers
Agent shipped and evaluation: Kanithanj.ai, a local-first desktop agent for my own job hunt where typed Rust gates (fit, cost, rate) make rule-based decisions before any model call, and a human-in-the-loop (HITL) step approves only CV changes, spend and posts. I evaluate it with a labelled set of real postings and outcomes: each routing decision is checked against the label, with metrics compared before and after every rule change, so a change that makes triage worse is caught before it ships.

Prototype to production, credentials and failures: My agent plugins started as prompts in one session and became 23 plugins and 49 skills in a public marketplace. Credentials never enter prompts or repositories; agents act through scoped tools, and in participatory-mesh bots can run only pre-approved, always-audited commands that no agent can switch off. Failures are handled by ensembly, a Rust and Model Context Protocol (MCP) kernel where coding agents (Grok, Cursor) propose work and one single-writer SQLite ledger authorizes, claims and completes it, so agents never collide, so a crashed agent's claim is visible and never silently repeated.

Non-engineering stakeholders: At Oneflow I founded the Integration Team and worked with sales and customer success to decide which customer relationship management (CRM) integrations to build (HubSpot, SuperOffice). We prioritised by deals blocked and support load, and the integrations reached production with paying customers.

Most impactful: At Oneflow I introduced TypeScript into a mixed FlowType and JavaScript codebase and wrote a script that converted files while keeping version history, saving 200+ hours and cutting type-related errors by 70%. Since then, building in public, I made kanithanj.ai, a local-first desktop agent for my own job hunt where typed Rust gates (fit, cost, rate) decide before any model call, and a human-in-the-loop (HITL) step approves only CV changes, spend and posts.

## Decisions for you
- See ElevenLabs note on the Platform Engineering pack: choose how many ElevenLabs applications.
- Answers describe an evaluation set of labelled postings: confirm you are happy to describe it this way.
