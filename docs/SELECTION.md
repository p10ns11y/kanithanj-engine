# How kanithanj selects postings

This is the internal selection pipeline in the core (`crates/core/src/select/`). Every step is deterministic and leaves a trace. A posting is shown only after it passes the hard gates. It is then scored, and each factor is explained.

```mermaid
flowchart TD
    subgraph SRC["1. Sources (ingest)"]
        A["Ashby and Greenhouse public board APIs<br/>(pull.py shape: firm, title, location, remote, age, url)"]
        R["source_rank.csv<br/>tier: official / verified_commercial / crowd_sourced<br/>yield = estimate + basis"]
    end
    A --> N["Normalise to contract postings<br/>published_at = fetched - age"]
    N --> D{"Duplicate?<br/>same normalised URL, or same firm + title + location"}
    D -->|yes| DD["duplicates.json"]
    D -->|no| O["Open = listed on a board that answered this pull"]
    R --> REL["Source table: reliability measured (boards answered / boards pulled),<br/>hire-rate yield copied as an estimate"]
    O --> G
    subgraph GATES["2. Hard gates (any fail = not shown)"]
        G["open"] --> F["fresh: age <= 21 days"] --> T["title family: fullstack, frontend, product, agentic, general"] --> W["work rights in the role's region<br/>(city, then named country, then remote words only = home region; anything else = unknown, fails)"] --> H["history: no same firm + role family rejection in 90 days, not already applied"]
    end
    H --> S
    subgraph SCORE["3. Factors (0..1, weight, threshold, basis, estimate flag)"]
        S["role_fit 0.16: skills named in the posting text that are in his public profile graph / all named skills (title rule if the text names none)"]
        C["city 0.06: cities.csv weighted total (Numbeo factors with weights.yaml city weights)"]
        FL["flow 0.24: hiring-flow clarity and length, estimate 0..5"]
        SI["si_wave 0.09: SI-native yes / partial / no"]
        SX["spacex_path 0.22: direct / high / med / low"]
        FR["freshness 0.05: 1 - age / 21"]
        UO["us_origin 0.18: HQ US 1.0, US-founded 0.6, other 0, unknown 0.3 (company_origin.csv, source + confidence)"]
        JB["joint bonus 0.10: flow x spacex_path when both met"]
    end
    S --> M
    UO --> M
    JB --> M
    C --> M
    FL --> M
    SI --> M
    SX --> M
    FR --> M
    M["score = weighted mean over known factors<br/>meets_criteria_pct = factors at or over threshold / 6<br/>(unknown counts as not met)"] --> RK["Rank: gates passed, criteria %, score, id"]
    RK --> P["pick / needs_user event + traces.json (every gate and factor)"]
    P --> E["select-eval: score past applications, compare with real outcomes"]
```

The history gate in this select lane still matches a case-folded firm name plus role family. The `today` hard-rules lane (`same_firm_reject`) is separate: it matches by normalised firm name alone within the reject window, and the skip reason cites the latest rejection's title and date.

## Inputs and where they live

| Input | In the repo | On the box only (loaded at runtime) |
|---|---|---|
| Job-board pull | `contract/fixtures/selection/pull.json` (38-row public subset) | the full pull (1,117 rows, 19 Oct) |
| Source ranking | `source_rank.csv` (personal references removed) | — |
| Weights and thresholds | `weights.json` (city weights from weights.yaml; factor weights are new and uncalibrated) | — |
| Cities | `cities.csv` (27 cities, Numbeo-derived total, basis) | — |
| Companies | `companies.csv` (10 firms: flow, SI-native, SpaceXAI path; all estimates) | — |
| Title families | `weights.json` → `title_families` ("general" accepts "software engineer" and "member of technical staff") | — |
| Profile | `profile.public.jsonl` (public core skills, niches, goal only; the loader refuses non-public nodes) | full graph |
| Work rights, history, outcomes | `private.synthetic.json` (synthetic) | `private.json`, `outcomes.json` (--private, --outcomes) |


## Career-page scrape fallback

When a URL is not an Ashby, Greenhouse, Lever or Workable board, ingest can scrape it with Firecrawl (`POST https://api.firecrawl.dev/v2/scrape`). This is a fallback, not a replacement for board APIs.

- Key: `FIRECRAWL_API_KEY` from the environment only, and only when the page has no embedded job data (JSON-LD JobPosting, or Teamtailor or Ashby page state). The key is never logged or written to disk.
- Request body: the public posting URL, `formats` (markdown plus optional JSON), and a fixed extract prompt. No resume, profile, claims or history.
- Title, location and description come from the markdown, deterministically (first useful heading; a labeled `Location:` line). The JSON extract is stored as `extract_hint` and is never used for fit scoring, eligibility, or the same-firm reject rule. An extract can answer a hiring-scope question with an equal-opportunity sentence, so it is not a fact source.
- Raw markdown is written under `--evidence-dir` as `<sha256>.md`. The posting records that path and hash.
- Source: `firecrawl:scrape`, quality tier `unofficial` (lower than official ATS board APIs).

## Commands

```
kanithanj ingest --run <id> --pull <pull.json>
`--source-rank` defaults to the bundled source_rank.csv. A `--pull` file may be the pull.py shape or a saved Ashby, Greenhouse or Lever `jobs[]` board.
kanithanj ingest --run <id> --url <career-page-url> --evidence-dir <dir> [--firm Acme]
kanithanj select --run <id> --config contract/fixtures/selection --private <box private.json> [--top 5]
kanithanj select-eval --config contract/fixtures/selection --private <box private.json> --outcomes <box outcomes.json>
```

`select` writes `store/<run>/traces.json` with every gate (pass, detail) and every factor (value, weight, threshold, met, basis, estimate). The `why` command reads the same store.

## How good is it (20 Oct 2026)

- The eval uses his past applications: 15 rows, 11 decided, 1 interview, 10 rejections, 0 offers. That is too few to calibrate weights; the numbers below are a baseline, not a success rate.
- With locations as recorded (none recorded): every row fails the work-rights gate, so the eval says nothing.
- With location assumed to be Stockholm: the pipeline would have held back 9 of 10 rejections (below 100% of criteria). It also held back the one interview (50%, since its company has no flow, SI or SpaceXAI data). Only one past application met 100%, and it was rejected (precision at 100% = 0 of 1).
- So the gap from the 99–100% target is large. The thresholds mostly flag missing company data, not real fit. Company factors exist for only 10 firms, and they are hand estimates.

## Known gaps

- Role fit counts named skills as equal; it does not tell required from nice-to-have, and short aliases (for example Go) are matched only in a few phrasings.
- Past applications have no saved posting text, so the eval still uses the title rule for them.
- Countries outside the city list and the UK/US/EU keywords (for example "Japan") are marked unknown and fail the work-rights gate, even where he could work (no country table yet).
- City politics, family and the tech-jobs and SI-ecosystem columns are empty upstream (see SOURCES.md on the box), so the city factor rests on 7 crowd-sourced Numbeo factors.
- Open means "listed in the latest pull". There is no per-posting HTTP check in the core; a re-pull closes postings that are gone.
- Hire-rate yields per source are industry estimates, not measured from his outcomes. There are no referral or DM rows yet.

## Two layers: preference and general (c33)

Every score comes in three parts, shown side by side in the CLI (`select`, `why`, `score`), the run JSON (`traces.json`, the `pick` event's `ranked` rows) and the MCP `candidates` resource. ACP, A2A and AG-UI carry the same CLI text and run events, so they show the same three parts.

- **preference**: his own order. Fast, clear hiring (`flow`) and the SpaceXAI path first, with a joint bonus when both are met; then a US-HQ company (`us_origin`, any country, never a filter); then role fit, city, SI wave and freshness. Unchanged by this layer.
- **general**: an expert view of mutual fit and the odds of an offer (`crates/core/src/select/general.rs`).
- **combined** = `blend.preference * preference + blend.general * general` (default 0.5 / 0.5). Ranking uses combined; with no general facts, combined equals preference.

Each part lists `factors_used` and a `coverage` figure: the share of that layer's weight that was actually known. Combined coverage is the blend-weighted mean of the two layers (a missing layer counts as 0). A combined score built from a few inputs therefore shows a low coverage, for example `combined 0.69 (cov 35%, 6 used)`.

### General weights (`weights.json` → `general.weights`, change freely)

| Factor | Weight | Sub-inputs (0..1, each with a basis) |
|---|---|---|
| skill_match | 0.20 | must-have overlap |
| hire_likelihood | 0.15 | seniority fit, posting freshness (from the posting date: 1.0 at 7 days or fewer, falling linearly to 0 at 28 days or more), referral or warm intro, unlike past rejection patterns |
| niche_fit | 0.15 | adjacent thinking, product-engineering creativity, catching bottlenecks early, human-approved agent tooling |
| comp_stability | 0.15 | pay vs debt plan, funding/runway, contract security |
| location_visa | 0.10 | Stockholm or EU remote, sponsored relocation, timezone/family |
| growth | 0.10 | team quality, mentoring manager, frontier problems |
| process_cost | 0.10 | rounds, take-home size, time to offer |
| culture | 0.05 | culture signals, layoff history, posting honesty |

Facts come from a per-posting file (`--general <file>`, keyed by posting id or firm). Real facts stay on the box; the repo has `general.synthetic.json` only.

- **Unknowns are never guessed.** A sub-input with no value is `unknown`. A factor's value is the mean of its known sub-inputs; a factor with none known is listed in `unknown_factors`, left out, and the remaining weights are renormalized.
- **Thin coverage.** When posting freshness is the only known hire-likelihood input, that factor carries `thin_coverage: true`: the odds of an offer then rest on the posting date alone. Each ranked row also carries `thin: true` when any general factor is thin, so views read the mark and never derive it.
- **Read vs derived posting age.** Each posting has `published_at_source`: `read` (the board's own date, the default for board pulls) or `derived` (worked out, for example from a relative "12 days old" or a note). A derived age gets confidence `general.derived_age_confidence` (default 0.5). Each sub-input shows its `confidence` and `source`; a factor counts with `weight × mean confidence` of its known sub-inputs (`effective_weight`), so a derived age both pulls less on the general score and lowers coverage. The run JSON's `fields.published_at` is labelled `derived` instead of `stated`.
- **Hard red flags veto.** Any entry in `red_flags` with `"hard": true` sets general and combined to 0 and `vetoed: true`; the preference score is still shown.

### Roles outside Sweden that need a visa: remote from SE and timezone

Rule from Peramanathan (21 Oct 2026): for a role whose listed place needs a visa or permit, remote-friendliness and timezone closeness to Stockholm should largely offset the visa penalty. Settings live in `weights.json` → `general.visa_remote`.

- **Hard check.** `work_rights` passes when his rights for the place are `yes`, or when the role is **remote from SE eligible**: the posting, pack or recruiter explicitly states the remote scope covers Sweden, EMEA, the EU or Europe (`remote_from_se: true`), or the posting is remote and its **location field** names that scope (for example "Remote - EMEA"). The job title never counts: "London, remote allowed" for an "FDE - EMEA" title stays `pending remote eligibility` until the scope is stated. That pass carries `status: remote_from_se_eligible` and the detail says "soft penalty". An on-site role keeps failing (`visa_required`). If remote eligibility is not stated, nothing is guessed: the check still fails and shows `pending remote eligibility` (`status: pending_remote_eligibility`). The run JSON also has `fields.remote_from_se`. Each ranked row carries the check as `work_rights`: `pass`, `fail`, or `pending` (`pending_remote_eligibility`), for views to show as is.
- **Timezone closeness** = `1 - |hours from Stockholm| / max_offset_h` (default 8), from the keyword map `tz_offset_h` (London -1, New York -6, San Francisco -9, ...). An office not in the map is unknown.
- **Scoring (general layer).** For a visa role, `location_visa` is rebuilt from `visa_penalty` (always 0, weight 1), `remote_from_se` (1, 0 or unknown; weight 2), `timezone_closeness` (weight 1) and the facts' `sponsored_relocation` if known; its factor weight is multiplied by `boost` (default 2, so 0.10 → 0.20 before renormalizing). Remote EMEA from a London office scores (0 + 2 + 0.875) / 4 = 0.72 on this factor, so remote plus a close timezone largely offsets the penalty; a remote San Francisco role scores lower.
- **No double count.** For a visa role the facts' `stockholm_or_eu_remote` and `timezone_family` are marked `superseded_by_visa_remote` and not counted: remote and timezone are each read once, inside `location_visa`. The preference `city` factor is unchanged and reads only city quality of life, not remote or timezone. Roles that need no visa are scored exactly as before (no boost). Because the rule reads only posting facts, a visa role's `location_visa` is known even when the general facts file has no entry for it.

### Freshness is the same in both layers

The preference `freshness` factor and the general `posting_freshness` input use one decay: 1.0 at 7 days or fewer, falling linearly to 0 at 28 days or more (the `fresh` hard check still drops postings older than `max_age_days`). A derived posting age counts at `derived_age_confidence` (default 0.5) of the factor weight in both layers, which lowers the score's pull and its coverage.

### No double count between process_cost and preference flow

The preference `flow` factor reads one signal: the `flow_est_0_5` column of `companies.csv` (how fast and clear the company's hiring is). `process_cost` reads only the general facts file, never that column. Speed is the one idea both could measure, so when `flow` is known for the posting, the `time_to_offer` sub-input is marked `deferred_to_preference_flow` and not counted; `process_cost` then rests on effort only (rounds, take-home size). When `flow` is unknown, `time_to_offer` counts as usual. The test `process_cost_and_preference_flow_never_read_the_same_signal` (`crates/core/tests/general.rs`) checks both: the signal names are disjoint, changing the flow column moves only preference, and changing process facts moves only general.

```
kanithanj select --run <id> --config contract/fixtures/selection --private <box private.json> --general <box general facts>
kanithanj score --config contract/fixtures/selection --private <box private.json> --postings <postings.json> [--general <facts>]
```
