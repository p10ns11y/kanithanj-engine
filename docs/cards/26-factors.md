# c26 factors (KSP-51) — high

Spec, written before the build. Weights from his revision (20 Oct 17:23 Stockholm).

1. `factor_weights`: flow 0.24, spacex_path 0.22, us_origin 0.18, role_fit 0.16, si_wave 0.09, city 0.06, freshness 0.05 (sum 1.00).
2. Joint bonus (weight 0.10): `score = base*(1-0.10) + 0.10*flow*spacex_path` when both meet their thresholds, else `base*(1-0.10)`. Both together beat either alone.
3. `us_origin` from `company_origin.csv` (co, hq_country, us_founded, hq_source, hq_confidence) for every company in the live pull and his past applications: US HQ 1.0, US-founded with non-US HQ 0.6, other 0.0, no row 0.3 (estimate, confidence 0.3). A ranking factor in any country, never a gate.
4. Every factor carries `confidence`. Hand-estimated company rows are 0.4, city (Numbeo, crowd-sourced) 0.6 and flagged estimate. A known factor below 0.5 confidence that misses its threshold is marked `low_confidence_miss` and left out of the meets-criteria denominator, so it cannot alone turn a pass into a fail.
5. select-eval checks: (a) pair test, identical postings except HQ, US ranks first; (b) ordering invariant on the live pull, `ordering violations 0`; (c) origin split of his outcomes (n, replied, positive, attention rate, insufficient-data flag below n=10); (d) HQ coverage of passing postings, target ≥ 90% non-estimate.
