//! text_fit: prepare's fallback score from posting text plus profile and claims.
use kanithanj_core::select::text_fit::{
    components_markdown, compute, compute_with, default_weights, scores_file_entry, FitContext, ProfileFacts,
};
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

fn facts() -> ProfileFacts {
    ProfileFacts::from_value(&serde_json::from_str::<Value>(&read("profile.facts.json")).unwrap())
}

fn ctx(p: &Posting) -> FitContext {
    FitContext { location: p.location.clone(), remote: p.remote, firm: Some(p.firm.clone()), facts: facts() }
}

fn scored(name: &str) -> kanithanj_core::select::text_fit::TextFit {
    let p = posting(name);
    compute_with(
        &p.title,
        p.description.as_deref(),
        Some(&read("profile.public.jsonl")),
        None,
        &default_weights(),
        &ctx(&p),
    )
    .unwrap()
}

#[test]
fn description_overlap_is_required_has_over_required_mentioned() {
    let p = posting("posting-described.json");
    let fit =
        compute(&p.title, p.description.as_deref(), Some(&read("profile.public.jsonl")), None, &default_weights())
            .unwrap();
    // TS + React possessed (core), Kubernetes lacked (peripheral); Go is nice-to-have.
    // Skills 40/50 + inferred product domain 25 − peripheral miss 4 = 61. Seniority omitted (no facts).
    assert_eq!(fit.score, Some(61.0), "{fit:?}");
    assert_eq!(fit.kind, "text_fit");
    assert_eq!(fit.unknown_reason, None);
    assert_eq!(fit.skills["required"]["has"], serde_json::json!(["skill:typescript", "skill:react"]));
    assert_eq!(fit.skills["required"]["lacks"], serde_json::json!(["vocab:kubernetes"]));
    assert_eq!(fit.skills["nice"]["lacks"], serde_json::json!(["vocab:go"]));
    assert!(fit.basis.contains("description"), "{}", fit.basis);
    assert_eq!(fit.components["skills"]["score"], 40.0);
    assert_eq!(fit.components["penalty_total"], 4.0);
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
    // Claims mention Kubernetes; remaining nice-to-have Go keeps skills off a bare 50. 47 + domain 25 = 72.
    assert_eq!(fit.score, Some(72.0), "{fit:?}");
    assert_eq!(fit.skills["required"]["lacks"], serde_json::json!([]));
    assert!(fit.skills["required"]["has"].as_array().unwrap().iter().any(|x| x == "vocab:kubernetes"));
}

#[test]
fn title_family_share_when_no_description() {
    let p = posting("posting-title-only.json");
    let fit =
        compute(&p.title, p.description.as_deref(), Some(&read("profile.public.jsonl")), None, &default_weights())
            .unwrap();
    // Product family skills typescript + react, both in the public graph, scaled 0.7 then capped.
    assert_eq!(fit.family.as_deref(), Some("product"));
    assert_eq!(fit.score, Some(50.0), "{fit:?}");
    assert!(fit.basis.starts_with("title family"), "{}", fit.basis);
    assert!(fit.basis.contains("low-confidence"), "{}", fit.basis);
    assert_eq!(fit.components["skills"]["score"], 35.0);
    assert_eq!(fit.components["confidence"], "low");
    assert_eq!(fit.components["title_only_capped"], true);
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
    assert_eq!(doc["scores"]["acme-title"]["score"], 50.0);
    assert_eq!(doc["scores"]["acme-title"]["kind"], "text_fit");
    assert!(doc["scores"]["acme-title"]["basis"].as_str().unwrap().starts_with("title family"));
    assert!(doc["scores"]["acme-title"]["components"]["skills"]["score"].is_number());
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
    let _: Posting = posting("posting-strong.json");
    let _: Posting = posting("posting-missing-req.json");
    let _: Posting = posting("posting-seniority.json");
    let _: Posting = posting("posting-weak.json");
}

#[test]
fn breakdown_orders_strong_missing_requirement_seniority_and_weak() {
    let strong = scored("posting-strong.json");
    let missing = scored("posting-missing-req.json");
    let seniority = scored("posting-seniority.json");
    let weak = scored("posting-weak.json");

    let s = strong.score.expect("strong");
    let m = missing.score.expect("missing");
    let j = seniority.score.expect("seniority");
    let w = weak.score.expect("weak");
    assert!(s > m, "strong {s} should beat missing-requirement {m}; strong={strong:?} missing={missing:?}");
    assert!(
        m > j,
        "missing-requirement {m} should beat seniority mismatch {j}; missing={missing:?} seniority={seniority:?}"
    );
    assert!(j > w, "seniority mismatch {j} should beat weak {w}; seniority={seniority:?} weak={weak:?}");
    assert!((85.0..100.0).contains(&s), "strong fit should be clearly high but not a bare 100, got {s} {strong:?}");
    assert!(w <= 25.0, "weak fit should be clearly low, got {w} {weak:?}");

    let pens = |fit: &kanithanj_core::select::text_fit::TextFit| -> Vec<String> {
        fit.components["penalties"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|p| p["reason"].as_str().map(String::from))
            .collect()
    };
    assert!(pens(&missing).iter().any(|r| r == "swedish required"), "{missing:?}");
    assert!(pens(&seniority).iter().any(|r| r.contains("seniority mismatch")), "{seniority:?}");
    assert_eq!(weak.components["skills"]["score"], 0.0, "{weak:?}");
    assert_eq!(weak.components["domain"]["score"], 0.0, "{weak:?}");

    let md = components_markdown(&strong);
    assert!(md.contains("- Skills:"), "{md}");
    assert!(md.contains("- Seniority:"), "{md}");
    assert!(md.contains("- Domain:"), "{md}");
    assert!(md.contains("- Total:"), "{md}");
}

#[test]
fn compute_is_deterministic_across_repeated_calls() {
    let a = scored("posting-strong.json");
    let b = scored("posting-strong.json");
    assert_eq!(a, b);
}

#[test]
fn title_only_product_fullstack_frontend_are_low_confidence_and_capped() {
    let profile = read("profile.public.jsonl");
    let w = default_weights();
    for title in ["Product Engineer", "Fullstack Engineer", "Frontend Engineer"] {
        let fit = compute(title, None, Some(&profile), None, &w).unwrap();
        let s = fit.score.unwrap_or_else(|| panic!("{title} unknown: {fit:?}"));
        assert!(s <= 50.0, "{title} title-only scored {s}, expected cap at 50: {fit:?}");
        assert_ne!(s, 100.0, "{title} must not saturate at 100");
        assert_eq!(fit.components["confidence"], "low", "{title}: {fit:?}");
        let reason = fit.components["confidence_reason"].as_str().unwrap_or("");
        assert!(reason.contains("title only"), "{title}: {reason}");
        assert!(fit.basis.contains("low-confidence"), "{title}: {}", fit.basis);
        let md = components_markdown(&fit);
        assert!(md.contains("Confidence: low"), "{title}: {md}");
        assert!(md.contains("Title-only cap:") || s < 50.0, "{title}: {md}");
    }
    // Matching seniority/domain facts must not lift a title-only posting over the cap.
    let p = posting("posting-title-only.json");
    let fit = compute_with(&p.title, None, Some(&profile), None, &w, &ctx(&p)).unwrap();
    assert!(fit.score.expect("title-only") <= 50.0, "{fit:?}");
    assert_eq!(fit.components["confidence"], "low");
}

#[test]
fn seniority_term_moves_score_for_the_same_skills() {
    let desc = Some("Requirements: TypeScript, React.");
    let profile = read("profile.public.jsonl");
    let w = default_weights();
    let base = FitContext { facts: facts(), remote: Some(true), ..FitContext::default() };
    let score_for = |title: &str| compute_with(title, desc, Some(&profile), None, &w, &base).unwrap();
    let senior = score_for("Senior Product Engineer");
    let unspecified = score_for("Product Engineer");
    let junior = score_for("Junior Product Engineer");
    let s = senior.score.expect("senior");
    let u = unspecified.score.expect("unspecified");
    let j = junior.score.expect("junior");
    assert!(s > u, "senior {s} should beat unspecified {u}; senior={senior:?} unspecified={unspecified:?}");
    assert!(u > j, "unspecified {u} should beat junior {j}; unspecified={unspecified:?} junior={junior:?}");
    assert_ne!(
        senior.components["seniority"]["score"], junior.components["seniority"]["score"],
        "seniority component must move: senior={senior:?} junior={junior:?}"
    );
}

#[test]
fn ts_react_and_k8s_uses_weighted_core_peripheral_not_unweighted_two_thirds() {
    let fit = compute(
        "Product Engineer",
        Some("Requirements: TypeScript, React and Kubernetes."),
        Some(&read("profile.public.jsonl")),
        None,
        &default_weights(),
    )
    .unwrap();
    assert_ne!(fit.score, Some(67.0), "old unweighted 2/3 must not return: {fit:?}");
    // required core TS+React (3+3) and peripheral k8s (1) => 6/7 of 50 = 43, plus a peripheral miss penalty.
    assert_eq!(fit.components["skills"]["score"], 43.0, "{fit:?}");
    assert!(fit.components["skills"]["note"].as_str().unwrap_or("").contains("core vs peripheral"), "{fit:?}");
    assert_eq!(fit.components["penalty_total"], 4.0, "{fit:?}");
    assert_eq!(fit.skills["required"]["has"], serde_json::json!(["skill:typescript", "skill:react"]));
    assert_eq!(fit.skills["required"]["lacks"], serde_json::json!(["vocab:kubernetes"]));
}

#[test]
fn unrelated_stack_stays_low_but_explains_components() {
    let fit = compute(
        "Java Backend Engineer",
        Some("Requirements: Java, Scala and Kotlin."),
        Some(&read("profile.public.jsonl")),
        None,
        &default_weights(),
    )
    .unwrap();
    let s = fit.score.expect("unrelated stack should still produce an explained score");
    assert!(s <= 25.0, "unrelated stack should stay low, got {s} {fit:?}");
    assert_eq!(fit.components["skills"]["score"], 0.0, "{fit:?}");
    let md = components_markdown(&fit);
    assert!(md.contains("- Skills:"), "must explain components, not a bare {s}: {md}");
    assert!(md.contains("- Total:"), "{md}");
    assert!(md.contains("Penalties:") || md.contains("lacked"), "{md}");
    assert!(fit.components["penalties"].as_array().map(|a| !a.is_empty()).unwrap_or(false), "{fit:?}");
}

fn has_penalty(fit: &kanithanj_core::select::text_fit::TextFit, needle: &str) -> bool {
    fit.components["penalties"]
        .as_array()
        .into_iter()
        .flatten()
        .any(|p| p["reason"].as_str().is_some_and(|r| r.contains(needle)))
}

fn score_desc(desc: &str) -> kanithanj_core::select::text_fit::TextFit {
    let ctx = FitContext { facts: facts(), remote: Some(true), ..FitContext::default() };
    compute_with(
        "Senior Product Engineer",
        Some(desc),
        Some(&read("profile.public.jsonl")),
        None,
        &default_weights(),
        &ctx,
    )
    .unwrap()
}

#[test]
fn swedish_requirement_matches_fluency_phrasing_and_ignores_plus() {
    let required = score_desc("Requirements: TypeScript, React. Fluency in Swedish.");
    assert!(has_penalty(&required, "swedish required"), "{required:?}");
    let native = score_desc("Requirements: TypeScript, React. Native level in Swedish and fluent in English.");
    assert!(has_penalty(&native, "swedish required"), "{native:?}");
    let plus = score_desc("Requirements: TypeScript, React. Swedish language skills are a plus.");
    assert!(!has_penalty(&plus, "swedish required"), "{plus:?}");
    let not_needed = score_desc("Requirements: TypeScript, React. You are not required to speak Swedish.");
    assert!(!has_penalty(&not_needed, "swedish required"), "{not_needed:?}");
}

#[test]
fn swedish_only_sales_role_is_explained_not_unknown() {
    let ctx = FitContext { facts: facts(), remote: Some(true), firm: Some("Acme".into()), ..FitContext::default() };
    let fit = compute_with(
        "Account Executive",
        Some("Native level in Swedish and fluent in English. Sell to private clinics."),
        Some(&read("profile.public.jsonl")),
        None,
        &default_weights(),
        &ctx,
    )
    .unwrap();
    assert!(fit.score.is_some(), "should explain a language miss rather than Unknown: {fit:?}");
    assert!(fit.score.unwrap() <= 25.0, "{fit:?}");
    assert!(has_penalty(&fit, "swedish required"), "{fit:?}");
    let md = components_markdown(&fit);
    assert!(md.contains("- Skills:"), "{md}");
    assert!(md.contains("- Total:"), "{md}");
}
