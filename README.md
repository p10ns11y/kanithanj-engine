# kanithanj

The private job-search engine: a Rust workspace that ingests public postings, ranks and selects them, and prepares application packs from a local CLI.
It is linked to [collab-finder](https://github.com/p10ns11y/collab-finder), the public job-seeker app. A shared data contract between the two is planned and not defined yet; today the only contract here is [`contract/`](contract/README.md) (`kanithanj.cli/v1`). No code is copied between them.

Design rules: [docs/design-principles.md](docs/design-principles.md).
Status and plan: see [ROADMAP.md](ROADMAP.md).

## Apply packs

Daily application packs are in [`data/apply-packs/`](data/apply-packs/README.md), redacted markdown only. Any machine reads them with `git pull`. CV PDFs, raw scrapes and the standing answers stay local.

Before a submit, run [`scripts/apply_packs/submit_guard.py`](scripts/apply_packs/submit_guard.py). The ledger and claim rules, including posting-id and URL aliases, are in [docs/DEDUPE.md](docs/DEDUPE.md) and [docs/apply-guide/CLAUDE-APPLY-GUIDE.md](docs/apply-guide/CLAUDE-APPLY-GUIDE.md).

```mermaid
flowchart LR
  classDef box fill:#713f12,stroke:#fbbf24,color:#fffbeb
  classDef gate fill:#4a044e,stroke:#e879f9,color:#fdf4ff
  classDef git fill:#14532d,stroke:#4ade80,color:#f0fdf4
  P[Daily prep] --> R[publish.py redact + scan] --> D[data/apply-packs] --> G[git pull on laptop-1 and mac-mini]
  class P box
  class R gate
  class D,G git
```

## CV engine

```mermaid
flowchart LR
  classDef data fill:#0c4a6e,stroke:#38bdf8,color:#f0f9ff
  classDef overlay fill:#1e1b4b,stroke:#c4b5fd,color:#f5f3ff
  classDef gate fill:#713f12,stroke:#fbbf24,color:#fffbeb
  classDef render fill:#14532d,stroke:#4ade80,color:#f0fdf4

  F[Fixture JSON + claims] --> P[Alex Example]
  P --> O[City and role overlay]
  O --> M[Stockholm / Berlin / London / Remote EU]
  M --> GATES
  subgraph GATES["Gates G1–G11"]
    direction TB
    G1[G1 content box] --- G2[G2 link width] --- G3[G3 keep together] --- G4[G4 orphans]
    G5[G5 1–2 pages] --- G6[G6 one column] --- G7[G7 reading order] --- G8[G8 URLs]
    G9[G9 no phone] --- G10[G10 claimed ids] --- G11[G11 name, email, edges]
  end
  GATES --> R[PDF]
  R --> N[Page-1 PNG]

  class F,P data
  class O,M overlay
  class G1,G2,G3,G4,G5,G6,G7,G8,G9,G10,G11 gate
  class R,N render
```

Four example-persona CVs, fixtures only: Stockholm, Berlin, London, Remote EU.
CI runs `demo-city-matrix.sh` and uploads the PDFs plus page-1 PNGs as the `cv-city-matrix` artifact. G1–G11 must all pass. A claims or profile path outside `cv/fixtures/` fails the job.

| Stockholm | Berlin | London | Remote EU |
|:---------:|:------:|:------:|:---------:|
| ![Stockholm](docs/img/cv-matrix/stockholm.png) | ![Berlin](docs/img/cv-matrix/berlin.png) | ![London](docs/img/cv-matrix/london.png) | ![Remote EU](docs/img/cv-matrix/remote-eu.png) |
| Forward Deployed Engineer | Staff Software Engineer | Software Engineer, Identity and Access Management | Senior Software Engineer |

## Job ingest

Public board APIs are the main source. A career page with no Ashby, Greenhouse, Lever or Workable board can be scraped as a fallback. Raw markdown is the evidence; any JSON extract is a hint only and never feeds fit, eligibility, or the same-firm reject rule.

```mermaid
flowchart LR
  classDef ats fill:#0c4a6e,stroke:#38bdf8,color:#f0f9ff
  classDef page fill:#713f12,stroke:#fbbf24,color:#fffbeb
  classDef ev fill:#14532d,stroke:#4ade80,color:#f0fdf4
  classDef hint fill:#4a044e,stroke:#e879f9,color:#fdf4ff
  classDef score fill:#1e1b4b,stroke:#c4b5fd,color:#f5f3ff

  U[Career page URL] --> Q{Known ATS board?}
  Q -->|Ashby / Greenhouse / Lever / Workable| A[Board API pull]
  Q -->|no| F[Firecrawl scrape]
  A --> P[Posting title, location, description]
  F --> M[Raw markdown]
  M --> E[Evidence file + sha256]
  M --> P
  F --> H[extract_hint]
  P --> S[Fit, eligibility, reject rule]
  H -.->|never| S

  class A,Q ats
  class U,F page
  class M,E ev
  class H hint
  class P,S score
```

See [docs/SELECTION.md](docs/SELECTION.md) for the scrape fallback spec.
