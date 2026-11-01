# kanithanj

The private job-search engine: a Rust workspace that ingests public postings, ranks and selects them, and prepares application packs from a local CLI.
It is linked to [collab-finder](https://github.com/p10ns11y/collab-finder), the public job-seeker app. A shared data contract between the two is planned and not defined yet; today the only contract here is [`contract/`](contract/README.md) (`kanithanj.cli/v1`). No code is copied between them.

Design rules: [docs/design-principles.md](docs/design-principles.md).
Status and plan: see [ROADMAP.md](ROADMAP.md).
