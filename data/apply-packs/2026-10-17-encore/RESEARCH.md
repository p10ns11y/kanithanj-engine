# Encore (encore.dev) as a job target: research, 2026-10-17

Tool labels: **[curl]** = raw scrape on the box (files in `raw/`), **[WF]** = WebFetch, **[WS]** = WebSearch snippet (not opened in full), **[GH-API]** = api.github.com, **[derived]** = my arithmetic on the sourced figures.
**Firecrawl:** not used. `npx firecrawl-cli` (v1.23.3) runs, but `--status` says "Not authenticated". There is no FIRECRAWL_API_KEY in the env, and `~/.config/firecrawl-cli/` holds only `interact-session.json`, with no credentials. Using it needs `firecrawl login` or a key.

## 1. Open roles
encore.dev/jobs [curl+WF] lists three cards. There are **no separate posting pages** (/jobs/engineering, /marketing and /open-application all return 404 [curl]), **no ATS** (the Ashby posting API returns "Not Found" for encore, encoredev and encore-dev, and Teamtailor returns 404 [curl]), and every "Apply" button is `mailto:[email]` [curl, jobs.html].

| Role | Location | Posted | Text on page |
|---|---|---|---|
| Engineering | Remote-first, Stockholm office, people across Europe | Not on encore.dev. Crane (Getro) board: "Posted on Aug 28, 2026", locations "London, UK · Stockholm, Sweden · Europe · Remote", status now "no longer accepting applications" [curl, crane_engineering.txt] | "We're hiring experienced engineers who care deeply about developer experience and want to work in a small, fast-moving team." |
| Marketing | same | Unknown | "experienced product marketers and developer advocates" |
| Open application | same | Crane board: "Posted on May 30, 2026", closed there. Older text on it: "primarily looking for candidates in our HQ location in Stockholm… can hire remotely… **unable to sponsor visas**" [curl, crane_open.txt] | "No specific format is required… We want your words, not an agent's." |

- **Requirements, nice-to-haves, stack, comp:** none listed on any role. **Unknown.** The Crane listings repeat the same one-liner.
- **What to send:** an email to [email]. No form, so no fields, questions or CV/cover-letter spec. Step 01 says "We review your application **and previous work**", so links to work matter.
- **Still hiring?** LinkedIn company posts dated 2026-08-04, 2026-08-31 and **2026-10-07** say: "hiring a small number of exceptional people across engineering and go-to-market… Hiring in Stockholm and remotely: encore.dev/jobs" [WS]. Marcus Kohlberg posted about a new hire (Lennart, ex-Spotify) on 2026-09-17 [WS], and Joel Wallner Blomster's "new joiner" post says he is joining to "help build the Encore platform" [WS].
- "We review every application, but due to volume, we may not be able to respond to everyone." [curl]

## 2. Hiring process [curl, jobs.txt]
1. Application review (application plus previous work)
2. Intro call with André or Marcus (the founders)
3. Take-home ("practical exercise… the kind of problems you would work on")
4. Assignment review (go through it and the feedback together)
5. "Meet your team" video call
6. Offer

## 3. Company
- **Product** [WF about, /ts]: an open-source infrastructure SDK (Encore.ts and Encore.go; **Encore for Python** previewed 14 Sep 2026 and **Rust** 22 Sep 2026, both "entering beta soon" [curl blog]). Infrastructure is declared in code, then Encore's platform provisions it in the customer's own AWS/GCP account (IAM, networking). It also covers local dev, a preview environment per PR, CI/CD, tracing and metrics, a service catalog, an **MCP server and guardrails for AI coding agents**, and Encore.ts request handling written in Rust ("9x faster than Express"). Side product **Leap** (leap.new) is an AI dev agent that builds Encore.ts apps, launched 28 May 2025 [WS: PRNewswire via Yahoo, encore.dev/blog/leap-is-here].
- **Customers named** [WF about]: Groupon, Coinbase (Echo), Pave Bank, Bookshop.org, Carla, Gradient Labs, Playwire, SugarCRM, Ashby; "30+ countries". Nordic9 says "200 production teams" [curl]. Dagens PS says "Coinbase, Groupon och mer än 150 andra företag" [curl].
- **GitHub** encoredev/encore [GH-API, 2026-10-17]: 12,457 stars, 639 forks, 137 open issues, MPL-2.0, created 2021-02-17, last push 2026-10-12. By bytes it is Go ≈58%, Rust ≈39%, TypeScript ≈2% [derived from gh_lang.json]. Top contributors: eandre, fredr, marcuskohlberg, ekerfelt, DomBlack, simon-johansson.
- **Size:** Swedish registry employees: 5 (2025), 6 (2024), 4 (2023) [curl allabolag]. A LinkedIn aggregate says 23 employees in 6 countries [WS]. Crane's board says "11-50" [curl]. The about page says "a team of engineers across Europe… Spotify, Google, and Nuxt" [WF]. There is a UK subsidiary, **ENCORETIVITY UK LTD** [WS allabolag]. The gap suggests non-Swedish staff aren't on the AB's payroll, but that is my inference.
- **Founders** [WF about]: André Eriksson (CEO, ex-Spotify staff engineer, started Encore as a side project in 2017, full time from 2020) and Marcus Kohlberg (about 8 years as product lead on Spotify Premium). Stefan Ekerfelt (ex-Google) joined early [curl dagensps]. Alexandre Chopin (Nuxt co-creator) became **Head of Developer Relations** on 7 Sep 2026 [curl blog].
- **Recent news (last ~6 months)** [curl blog unless noted]:
  - 2 Jun 2026: seed round (see §6).
  - 3 Jul 2026: Dagens PS article.
  - Jul 15: "We compiled our TypeScript parser to WASM".
  - Jul 21: "Sandboxing an agent's code isn't the same as trusting it".
  - Jul 28: AWS Rust SDK / SQS post.
  - Aug 18: "We rebuilt the Linux microVM stack on Apple Silicon".
  - Sep 2: Encore × Entire.
  - Sep 7: Chopin joins.
  - Sep 8: × Daytona.
  - Sep 14/22: Python/Rust previews.
  - Sep 15: × E2B.
  - Sep 29: × Bird.
  - Oct 6: × SurrealDB.
  - LinkedIn: "grown more in the last few months than the previous four years combined… billions of requests processed" [WS].
  - The direction is clear: agent sandboxes and agent-safe backends.
- **Culture signals** [WF about/jobs]: "High trust, real ownership, ambitious work"; "small, senior team"; "remote-first and care more about what you build than where or when you work". Principles: Start with the problem / Take it all the way / Make complexity disappear / Learn through shipping / Raise the standard.
- **Name collision:** "Encore AI" (New York, formerly Insait IO, $30M Series A in Jul 2026) is a **different company** [WS PRNewswire]. Don't mix them up.

## 4. AI-written application policy
- On /jobs: "No specific format is required… **We want your words, not an agent's.**" [curl]
- No other AI/agent policy was found on /jobs, /about, /press or the Crane listings. The application text must be written by him. Facts and links can be prepared for him to use.

## 5. Fit notes (against his profile)
**Strong overlap**
- Senior TypeScript/React fullstack, including the TS migration at Oneflow. Encore.ts is their flagship SDK, and the jobs page leads with "care deeply about developer experience".
- Agent tooling (ensembly-mcp, the collab-finder approval loop, agent-prompt-tuning-lab). This maps directly onto Encore's current direction: an MCP server, guardrails, sandbox integrations (E2B, Daytona, Entire), "humans and agents".
- Stockholm-based Swedish citizen. The old open-application text preferred Stockholm HQ and they can't sponsor visas, so both work in his favour.
- Team lead (Oneflow, Oct 2021 – Dec 2022) suits a small senior team where people "take it all the way".

**Gaps / risks**
- **Go and Rust:** the core repo is ≈58% Go and ≈39% Rust, with TS ≈2%. The compiler/parser, runtime and Rust request layer are where much of the engineering sits. He has no listed Go or Rust.
- **Infra depth:** AWS/GCP provisioning, IAM, networking, Kubernetes import, microVMs. Not on his profile as far as I know.
- MongoDB isn't a selling point. Encore's primitives are PostgreSQL, Pub/Sub and Redis.
- Python is lighter, and Encore.py is new.
- No JD exists, so seniority and stack expectations are **Unknown**. Expect a practical take-home.
- Candidate "previous work" to point at (his choice, his words): public agent-tooling repos, and ideally a small Encore.ts app that uses their MCP server.

## 6. Company economy
**Legal entity** [WS+curl allabolag, bolagsfakta, merinfo]
- **Encoretivity AB**, org.nr **[id]**, aktiebolag, status active.
- Started 2021-05-11, registered 2021-06-14.
- Seat and address: Kungsholms Strand 127, 112 34 Stockholm. SNI 62100 (Dataprogrammering).
- VD: André Eriksson. Signatory: Eriksson or Kohlberg jointly with a board member.
- 34 owners (UC via allabolag). One subsidiary: ENCORETIVITY UK LTD.

**Annual reports (tSEK, fiscal year = calendar year; 2021 is a 7-month first year)** [curl, allabolag `__NEXT_DATA__` → `raw/allabolag_accounts_table.tsv`; 2025 cross-checked with merinfo [WS] and Dagens PS [curl]]

| Year | Omsättning | Nettoomsättning | Årets resultat | EBITDA | Rörelsekostnader | Eget kapital | Kassa & bank | Summa tillgångar | Soliditet | Anställda |
|---|---|---|---|---|---|---|---|---|---|---|
| 2025 | 7,522 | 7,508 | −8,479 | −8,435 | −15,979 | 6,276 | 6,295 | 8,013 | 78.3% | 5 |
| 2024 | 1,722 | 1,721 | −10,562 | −10,536 | −12,281 | 12,466 | 12,615 | 13,405 | 93.0% | 6 |
| 2023 | 1,124 | 1,101 | −5,216 | −5,191 | −6,365 | 11,202 | 7,434 | 11,660 | 96.1% | 4 |
| 2022 | 78 | 78 | −6,757 | −6,784 | −6,901 | 16,418 | 14,153 | 16,875 | 97.3% | 4 |

- Revenue grew about 4.4x from 2024 to 2025 [derived]. Dagens PS: "Omsättningen ökade till 7,5 miljoner kronor under 2025, upp från 1,7… förlusten landade på 8,5 miljoner" [curl].
- Equity rolled forward implies about +11.8 MSEK new equity in 2024 and about +2.3 MSEK in 2025 [derived; the filings themselves were not opened].
- I did not get the proff.se figures (the page fetched the same Next.js shell). allabolag was used instead.

**Funding rounds**
| Date | Round | Amount | Lead / investors | Source |
|---|---|---|---|---|
| 19 Apr 2022 | "Seed", later described as pre-seed | $3M | Lead Crane Venture Partners; Acequia Capital, Essence VC, Third Kind VC; angels including Bucky Moore (Kleiner Perkins) and Mehdi Ghissassi (DeepMind) | [WS] PRNewswire 2022, encore.dev blog |
| 2023 (extension) | Pre-seed extension | Unknown; total pre-seed "$4M" | Crane-led | [curl] encore.dev/press, [curl] Nordic9 |
| 2 Jun 2026 | Seed | €5.9M (≈$6.8M) | Lead **DIG Ventures**; Crane, Acequia, Third Kind, Essence, Alliance VC. Nordic9 total raised: $10.79M | [curl] nordic9 |
| Jul 2026 | Same round, Swedish reporting | **66 MSEK** new, plus about 15 MSEK convertible converted to shares; valuation **413 MSEK** (vs 162 MSEK in 2022) | "sannolikt schweiziska Dig Ventures" | [curl] Dagens PS, 3 Jul 2026 |

- Other backers named on /about: Scott Belsky, Matt Robinson, David Cramer, Nicolas Dessaigne, Ian Hogarth, Theo Browne, Carmen Rico [WF].
- Crunchbase amounts are paywalled. It lists "Pre-Seed", lead Crane [WS].

**Runway signals**
- End-2025 cash was 6.3 MSEK against a 2025 net loss of 8.5 MSEK, so under a year of runway before the round [derived].
- Then 66 MSEK of new money (Jul 2026) [curl Dagens PS]. At the 2025 cost base (16 MSEK opex) that is roughly 4+ years. At a larger hiring cost base it is less. Actual 2026 burn is **Unknown**.
- Hiring posts from Aug to Oct 2026 and new hires (Chopin, Lennart, Joel) point to spending on growth [WS].
- Nordic9 notes the round came "absent of disclosed paying customer revenue or ARR metrics" [curl]. ARR is **Unknown**.

**Pricing / revenue model** [curl pricing.txt, WF about]
- **Starter:** free.
- **Pro:** $49/member/mo, plus $99 per AWS/GCP environment/mo (metered hourly), plus $2.50 per resource per env/mo, plus $1.20 per 1M traces over 20M. 14-day trial. Month-to-month.
- **Enterprise:** custom pricing, annual agreements, SSO/RBAC, SOC 2 help, TAM, SLAs.
- Cloud usage is billed by AWS/GCP directly, with no Encore markup. That makes this a platform-fee SaaS on top of an open-source SDK.
- There are startup and open-source credit programmes.

## 7. Firecrawl re-crawl deltas (2026-10-17 ~22:35–22:45 Europe/Stockholm)
Firecrawl CLI v1.23.3, authenticated via env key. Credits went from 1,296 to 1,274 (**22 used**). Raw output is in `firecrawl/`: `map.txt` (723 URLs), `jobs/about/press/blog.json` and `.md`, `scrapes/*.md`, `search_*.json`. Label **[FC]**.

**Jobs: nothing hidden.**
- The rendered /jobs markdown and raw HTML match the curl pass. There are still 3 roles, all "Apply via email" to [email], with no requirements, stack, comp, extra roles or extra AI policy [FC https://encore.dev/jobs].
- The site map lists no other job or careers URLs [FC map].
- The only added link on /jobs is "See how we work →" to /about#how-we-work, which holds the same five principles already listed.
- The /jobs page embeds Cal.com booking links for the founders (cal.com/eandre, cal.com/marcus-kohlberg, cal.com/team/encore). These are sales or demo booking widgets, not hiring links [FC links].

**Corrections**
- Blog post dates on the article pages are **one day earlier** than on the blog index I quoted [FC article pages]:
  - Chopin joined **Sep 6, 2026** (https://encore.dev/blog/alexandre-chopin-joins-encore)
  - Encore.py Sep 13 (/blog/encore-py)
  - Encore.rs Sep 21 (/blog/encore-rs)
  - E2B Sep 14 (/blog/encore-e2b-sandboxes)
  - Daytona Sep 7 (/blog/encore-daytona-sandboxes)
  - Entire Sep 1 (/blog/entire-encore)
  - microVM post Aug 17 (/blog/firecracker-apple-silicon)
  - Agent-verify post Jul 20 (/blog/agent-verify-loop)
  - SurrealDB Oct 5, Bird Sep 28
- The investors section on /about lists, by logo: Crane VC, **DIG Ventures**, Essence VC, Acequia Capital, 3KVC (Third Kind) and **Alliance VC** [FC https://encore.dev/about]. This matches the Nordic9 June 2026 round, so the company itself confirms DIG and Alliance as investors.

**New facts**
- **Engineering environment** [FC https://encore.dev/blog/firecracker-apple-silicon]:
  - "since mid-2022 every one of those builds has run inside a Firecracker microVM."
  - "most engineers at Encore develop on a Mac."
  - They built **crackling**, "a single microVM API that drives Firecracker on Linux and Apple's hypervisor on macOS."
  - This is the low-level systems side of the job (VMs, Linux images).
- **Who writes the blog:** Ivan Cernja wrote most of the recent posts (Python, Rust, E2B, Daytona, Entire, microVM, agent-verify). Marcus Kohlberg wrote the Chopin post [FC].
- **Agent tooling detail** [FC https://encore.dev/docs/ai-integration, https://encore.dev/docs/platform/cloud-mcp]:
  - Agent skills package: `npx add-skill encoredev/skills -a cursor -a claude-code`.
  - The local MCP server is started with `encore mcp start` / `encore mcp run --app=…`. Rules files come from `encore llm-rules init`. It lets an agent inspect services, APIs and middleware, read schemas, query local DBs, call endpoints and read traces.
  - The **Cloud MCP server** at `https://api.encore.dev/mcp` (OAuth or Bearer API key) gives agents production traces, deploy status, environment config and infrastructure metadata.
  - There is an SI-assisted migration workflow (/docs/ai-migration).
- **DI article, 2026-01-08,** "Spotify-veteranerna utmanar Lovable – så mycket hajp" (https://www.di.se/digital/spotify-veteranerna-utmanar-lovable-sa-mycket-hajp/). It's linked from /about. The body is paywalled. Visible: the photo caption names Marcus Kohlberg as "produktchef" and André Eriksson as "vd" [FC].
- **The Hub profile** (https://thehub.io/startups/encore) [FC]. It looks stale: 2022 images, "1-10 employees", "Seed".
  - Perks listed: flexible working hours, **equity package**, social gatherings, coffee and snacks, near public transit ("See all 17 benefits"; the rest didn't render).
  - No open jobs listed.

**Searches** [FC search]
- "Encore encore.dev hiring engineer 2026" only surfaces encore.dev/jobs. The other hits are unrelated companies named Encore (Encore Global, Encore Technologies, Encore Talent).
- "Encoretivity" adds SiliconANGLE, 19 Apr 2022, "Encore raises $3M…" (https://siliconangle.com/2022/04/19/encore-raises-3m-automate-backend-development-distributed-cloud-systems/), plus the encore.dev/contact page naming Encoretivity AB. No new funding or team-size data.

**Still Unknown:** requirements, stack expectations per role, comp, posted date on encore.dev, exact headcount, 2026 burn and ARR.
