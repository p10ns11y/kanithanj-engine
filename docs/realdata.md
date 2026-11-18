# Real data, local only (KSP-51)

Real postings, ledger and profile never enter git, CI, a PR or a hosted model. They live in a data dir
outside the repo, on the box or laptop-1 only.

Exception: daily apply packs are kept in git as redacted markdown under `data/apply-packs/` (owner decision, 18 Nov 2026). Only `scripts/apply_packs/publish.py` writes there; see [data/apply-packs/README.md](../data/apply-packs/README.md).

Build the data dir (no network):

    python3 scripts/realdata-prep.py --jobs <jobindex>/jobs.jsonl --watchlist <apply-watch>/WATCHLIST.json \
      --tracker <apply-packs>/TRACKER.md --out ~/.local/share/kanithanj/data

Point the CLI and the real-data tests at it:

    export KANITHANJ_DATA_DIR=~/.local/share/kanithanj/data
    kanithanj --home ~/.local/share/kanithanj/home today --run run-r1 --data-dir "$KANITHANJ_DATA_DIR" --top 5
    kanithanj --home ~/.local/share/kanithanj/home why --run run-r1 --id <posting_id> --data-dir "$KANITHANJ_DATA_DIR"
    KANITHANJ_DATA_DIR=... cargo test -p kanithanj-core --test why_rules

A data dir inside the repo is refused. `why` is rules only (det:why@2): no network, no model.
Without KANITHANJ_DATA_DIR the real-data tests print "skipped" and pass.
