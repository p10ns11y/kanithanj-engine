# kanithanj

The private job-search engine: a Rust workspace that ingests public postings, ranks and selects them, and prepares application packs from a local CLI.
It is linked to [collab-finder](https://github.com/p10ns11y/collab-finder), the public job-seeker app. A shared data contract between the two is planned and not defined yet; today the only contract here is [`contract/`](contract/README.md) (`kanithanj.cli/v1`). No code is copied between them.

Design rules: [docs/design-principles.md](docs/design-principles.md).
Status and plan: see [ROADMAP.md](ROADMAP.md).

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
