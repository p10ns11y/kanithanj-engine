# c33 General expert layer next to preference — high

Spec, written before the build. A second, general scoring layer beside his preference layer, with both shown separately.

- `select::general::score_general`: 8 weighted factors from `weights.json` → `general.weights` (0.20 skill, 0.15 hire likelihood, 0.15 niche, 0.15 pay and stability, 0.10 location/visa, 0.10 growth, 0.10 process cost, 0.05 culture).
- Unknown sub-inputs are marked unknown; empty factors are left out and weights renormalized. Never guessed.
- A hard red flag vetoes: general and combined = 0, `vetoed: true`.
- Combined = blend of preference and general (default 0.5 / 0.5, configurable); ranking uses combined.
- Every layer carries `score`, `coverage` (share of weight known) and `factors_used`, in the CLI, traces, pick events and the MCP candidates resource.
- process_cost never reads the preference flow signal; `time_to_offer` defers to flow when flow is known (see SELECTION.md).
- New `kanithanj score` command: score a postings file without a run store.

Done when: tests cover weights, three scores with coverage, unknown layer, veto, blend, and the no-double-count rule; CI green; a box run scores the current packs with output kept off git.
