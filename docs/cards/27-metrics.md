# c27 metrics (KSP-49) — standard

Spec, written before the build. `kanithanj metrics --config DIR --private BOX --outcomes BOX [--traces FILE] [--json]`.

Every metric is `{name, value, n, insufficient_data: n < 10, basis}`; a metric with no data has value null and says what is missing.

- calibration_brier, calibration_ece (5 bins; gate <= 0.15): meets-criteria % as p vs interview/offer over decided rows. Flagged DEGENERATE when every row has the same p.
- attention_rate overall and per meets-criteria band (high >= 75, mid 40-75, low < 40).
- funnel: applied, reply, interview, offer conversions.
- attention_rate_us_hq / attention_rate_non_us from the select-eval origin split.
- label_coverage: share of gate-passing factor cells with a non-estimate label (needs --traces).
- time_to_response_days, source_yield, precision_at_5_today, freshness_loss: reported as no data until the outcomes and approvals carry dates, sources and approvals.
