//! text_fit: prepare's fallback score from posting text plus profile and claims.
use kanithanj_core::select::text_fit::{compute, default_weights, scores_file_entry};
use kanithanj_core::sweep::Posting;
use serde_json::Value;
use std::path::PathBuf;

fn fx(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/text-fit").join(name)
}

fn read(name: &str) -> String {
    std::fs::read_to_string(fx(name)).unwrap()
}

fn posting(name: &str) -> Posting {
    serde_json::from_str(&read(name)).unwrap()
}

#[test]
fn description_overlap_is_required_has_over_required_mentioned() {
    let p = posting("posting-described.json");
    let fit =
        compute(&p.title, p.description.as_deref(), Some(&read("profile.public.jsonl")), None, &default_weights())
            .unwrap();
    // TS + React possessed, Kubernetes lacked; Go is nice-to-have and does not lower the value.
    assert_eq!(fit.score, Some(67.0), "{fit:?}");
    assert_eq!(fit.kind, "text_fit");
    assert_eq!(fit.unknown_reason, None);
    assert_eq!(fit.skills["required"]["has"], serde_json::json!(["skill:typescript", "skill:react"]));
    assert_eq!(fit.skills["required"]["lacks"], serde_json::json!(["vocab:kubernetes"]));
    assert_eq!(fit.skills["nice"]["lacks"], serde_json::json!(["vocab:go"]));
    assert!(fit.basis.contains("description"), "{}", fit.basis);
}

#[test]
fn claims_can_mark_a_vocab_skill_as_possessed() {
    let p = posting("posting-described.json");
    let fit = compute(
        &p.title,
        p.description.as_deref(),
        Some(&read("profile.public.jsonl")),
        Some(&read("cv-claims.md")),
        &default_weights(),
    )
    .unwrap();
    // Claims mention Kubernetes, so the required set is all possessed: 100.
    assert_eq!(fit.score, Some(100.0), "{fit:?}");
    assert_eq!(fit.skills["required"]["lacks"], serde_json::json!([]));
    assert!(fit.skills["required"]["has"].as_array().unwrap().iter().any(|x| x == "vocab:kubernetes"));
}

#[test]
fn title_family_share_when_no_description() {
    let p = posting("posting-title-only.json");
    let fit =
        compute(&p.title, p.description.as_deref(), Some(&read("profile.public.jsonl")), None, &default_weights())
            .unwrap();
    // Product family skills: typescript + react, both in the public graph.
    assert_eq!(fit.family.as_deref(), Some("product"));
    assert_eq!(fit.score, Some(100.0), "{fit:?}");
    assert!(fit.basis.starts_with("title family"), "{}", fit.basis);
}

#[test]
fn unknown_without_profile_or_claims() {
    let p = posting("posting-described.json");
    let fit = compute(&p.title, p.description.as_deref(), None, None, &default_weights()).unwrap();
    assert_eq!(fit.score, None);
    assert_eq!(fit.unknown_reason.as_deref(), Some("no profile or claims to score against"));
}

#[test]
fn unknown_when_title_has_no_family_and_description_names_no_skill() {
    let fit = compute(
        "Wizard",
        Some("A kind team and great snacks."),
        Some(&read("profile.public.jsonl")),
        None,
        &default_weights(),
    )
    .unwrap();
    assert_eq!(fit.score, None, "{fit:?}");
    assert_eq!(fit.unknown_reason.as_deref(), Some("posting text names no scoreable skills and no title family"));
}

#[test]
fn generated_scores_file_matches_ranker_shape() {
    let p = posting("posting-title-only.json");
    let fit = compute(&p.title, None, Some(&read("profile.public.jsonl")), None, &default_weights()).unwrap();
    let doc = scores_file_entry("acme-title", &fit);
    assert_eq!(doc["scores"]["acme-title"]["score"], 100.0);
    assert_eq!(doc["scores"]["acme-title"]["kind"], "text_fit");
    assert!(doc["scores"]["acme-title"]["basis"].as_str().unwrap().starts_with("title family"));
}

#[test]
fn refuses_a_non_public_profile_node() {
    let err = compute(
        "Product Engineer",
        None,
        Some(r#"{"id":"x","type":"Skill","visibility":"private","label":"X"}"#),
        None,
        &default_weights(),
    )
    .unwrap_err();
    assert!(err.contains("non-public"), "{err}");
}

#[test]
fn fixture_postings_deserialize() {
    let _: Value = serde_json::from_str(&read("posting-described.json")).unwrap();
    let _: Posting = posting("posting-described.json");
    let _: Posting = posting("posting-title-only.json");
}
