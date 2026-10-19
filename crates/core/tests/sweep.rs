//! Ported from prototype tests/test_sweep.py (6 cases).
use kanithanj_core::sweep::{normalise_url, sweep_config, title_family, Swept};
use std::collections::BTreeSet;
use std::path::PathBuf;

const NOW: &str = "2026-10-19T12:00:00+00:00";

fn run() -> Swept {
    let cfg = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/n1/sources.json");
    sweep_config(&cfg, NOW).unwrap()
}

#[test]
fn all_known_shapes_parse() {
    let s: BTreeSet<String> = run().accepted.iter().map(|p| p.source.clone()).collect();
    assert_eq!(s, ["ashby", "greenhouse", "lever", "platsbanken", "teamtailor"].map(String::from).into());
}

#[test]
fn exact_dedupe_and_closed_and_unknown() {
    let r = run();
    let mut reasons: Vec<&str> = r.dropped.iter().map(|d| d.reason.as_str()).collect();
    reasons.sort();
    assert_eq!(reasons, ["closed", "closed", "duplicate_exact", "unknown_shape"]);
    assert_eq!(r.accepted.len(), 8);
    assert_eq!(r.accepted.iter().map(|p| &p.posting_id).collect::<BTreeSet<_>>().len(), 8);
}

#[test]
fn url_normalisation_strips_tracking() {
    assert_eq!(normalise_url("HTTPS://www.X.io/a/?utm_source=q&b=1#f"), normalise_url("https://x.io/a?b=1"));
}

#[test]
fn permit_mapping() {
    let r = run();
    let by = |t: &str| r.accepted.iter().find(|p| p.title == t).unwrap().work_permit.clone();
    assert_eq!(by("Product Engineer").as_deref(), Some("no"));
    assert_eq!(by("Systemutvecklare").as_deref(), Some("yes"));
}

#[test]
fn deterministic() {
    assert_eq!(run(), run());
}

#[test]
fn title_family_strips_seniority() {
    assert_eq!(title_family("Senior Backend Engineer II"), title_family("Backend Engineer"));
}
