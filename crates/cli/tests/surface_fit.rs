//! One posting, three surfaces. The CLI, MCP and web wrappers all call `surface::assess`.
use kanithanj_app::surface_fit as web_fit;
use kanithanj_cli::mcp::surface_fit as mcp_fit;
use kanithanj_cli::surface_fit as cli_fit;
use kanithanj_core::surface::{assess, SurfaceInput};

#[test]
fn cli_mcp_and_web_report_the_same_score_and_freshness() {
    let profile = include_str!("../../core/tests/fixtures/text-fit/profile.public.jsonl");
    let posting = SurfaceInput {
        title: "Product Engineer",
        description: None,
        published_at: Some("2026-08-01T00:00:00Z"),
        listed: true,
        now: "2026-10-19T12:00:00Z",
        profile: Some(profile),
        claims: None,
    };
    let want = assess(&posting).unwrap();
    assert_eq!(want.score, Some(50.0), "title-only fit is the shared cap");
    assert!(want.live, "the source still lists it");
    assert_eq!(want.freshness_days, Some(79));
    assert_eq!(cli_fit(&posting).unwrap(), want);
    assert_eq!(mcp_fit(&posting).unwrap(), want);
    assert_eq!(web_fit(&posting).unwrap(), want);
}
