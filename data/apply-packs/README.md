# Apply packs

Daily application packs live here. This folder is the one place to read them, from any machine, with a plain `git pull`.

```mermaid
flowchart LR
  classDef box fill:#713f12,stroke:#fbbf24,color:#fffbeb
  classDef gate fill:#4a044e,stroke:#e879f9,color:#fdf4ff
  classDef git fill:#14532d,stroke:#4ade80,color:#f0fdf4
  classDef read fill:#0c4a6e,stroke:#38bdf8,color:#f0f9ff

  P[Daily prep on the box] --> W[Working dir: PDFs, forms, scrapes, local answers]
  W --> R[publish.py: .md only, redact]
  R --> S{privacy + host-alias scan}
  S -->|hit| X[file not written, run fails]
  S -->|clean| D[data/apply-packs/DATE-SLUG/]
  D --> M[main on GitHub]
  M --> L1[laptop-1: git pull]
  M --> MM[mac-mini: git pull, Claude Code reads]
  M --> B[ensembly backup copy]

  class P,W box
  class R,S,X gate
  class D,M git
  class L1,MM,B read
```

## Layout

    data/apply-packs/
      TRACKER.md                    one row per application
      <date>-<slug>/                one prep run, e.g. 2026-11-18-daily
        INDEX.md  READY.md          the run's list and its single ready card
        <company>-<role>/PACK.md    one pack per role
      <date>-<name>.md              loose lists (submit order, decisions)

## What is not here, on purpose

- CV PDFs and any PDF, PNG or JSON: they carry the phone number or email. They stay in the box working dir.
- `work/`, `raw/`, `pages/`, `extract/`, scrapes and logs.
- The standing answers (`standing-answers.local.json`) and any `*.local.*` overlay. They hold contact details. `.gitignore` drops them and `scripts/privacy-scan.py` fails if one is ever staged.

## Redaction

`scripts/apply_packs/publish.py` replaces, in every copied file: the owner's name `[name]`, emails `[email]`, phones `[phone]`, contact strings from the standing answers `[contact]`, personal answers (date of birth, gender, pronouns and similar) `[private]`, personal ids `[id]`, profile URLs `[profile-url]`, private host names `[host]`, home paths `~`, and box paths `<box>`. Then it scans each file again. Any hit, or anything that looks like a secret, stops that file and fails the run. Hits print the rule and path, never the value.

## Publish and check

    python3 scripts/apply_packs/publish.py --src-root <box packs dir> \
      --standing <standing-answers.local.json> --deny <host deny list> 2026-11-18-daily
    python3 scripts/apply_packs/pack_check.py --standing <standing-answers.local.json> data/apply-packs/2026-11-18-daily/*/PACK.md

`already_applied.py` (called first by `pack_check.py`) blocks a pack when the same company+role or posting_id already appears as submitted, rejected, withdrawn, or another applied status in `TRACKER.md` and the kanithanj ledger (`KANITHANJ_LEDGER`, required). A prepared or ready row does not block. If the ledger is missing, the check exits non-zero. A non-zero exit stops the pack.

`pack_check.py` accepts a free-text start date ("by agreement", "Available now; can start within two weeks of an offer"). It fails a line only when that line gives a concrete start date that the standing answers do not.

## Read on another machine

    git -C <kanithanj clone> pull --ff-only
    ls <kanithanj clone>/data/apply-packs/
