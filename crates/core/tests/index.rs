//! Index age and a single-posting check. No network. Synthetic board only.
use kanithanj_core::index::{self, INDEX_WARN_DAYS, REFRESH};

const JOBS: &str = "\
{\"url\":\"https://jobs.example.test/old\",\"title\":\"Old\",\"posted_at\":\"2026-09-01\"}\n\
{\"url\":\"https://jobs.example.test/new\",\"title\":\"Platform Engineer\",\"published_at\":\"2026-10-26T00:00:00Z\"}\n\
{\"url\":\"https://jobs.example.test/none\",\"title\":\"Undated\"}\n";

const BOARD: &str = r#"{
  "jobs": [
    {
      "id": "11111111-1111-4111-8111-111111111111",
      "title": "Platform Engineer",
      "jobUrl": "https://jobs.example.test/board/11111111-1111-4111-8111-111111111111",
      "applyUrl": "https://jobs.example.test/board/11111111-1111-4111-8111-111111111111/application",
      "isListed": true
    },
    {
      "id": "22222222-2222-4222-8222-222222222222",
      "title": "Closed role",
      "jobUrl": "https://jobs.example.test/board/22222222-2222-4222-8222-222222222222",
      "isListed": false
    }
  ]
}"#;

const APPLY_OPEN: &str = r#"<main><form class="application-form"><input name="name"></form></main>"#;
const APPLY_CLOSED: &str = r#"<main><p>This job is no longer available.</p><form></form></main>"#;

#[test]
fn newest_listed_date_is_23_days_on_2026_11_18_and_warns_after_7() {
    let s = index::index_status(JOBS, "2026-11-18", INDEX_WARN_DAYS);
    assert_eq!(s.newest.as_deref(), Some("2026-10-26"));
    assert_eq!(s.age_days, Some(23));
    assert!(s.stale);
    assert_eq!(s.warning.as_deref(), Some("job index is 23 days old (warn after 7)"));
}

#[test]
fn a_two_day_old_index_is_not_stale() {
    let s = index::index_status(JOBS, "2026-10-28", INDEX_WARN_DAYS);
    assert_eq!(s.age_days, Some(2));
    assert!(!s.stale);
    assert!(s.warning.is_none());
}

#[test]
fn format_names_the_refresh_command_and_warns() {
    let s = index::index_status(JOBS, "2026-11-18", INDEX_WARN_DAYS);
    let text = index::format_index(&s, false, true);
    assert!(text.starts_with("refresh\n"), "{text}");
    assert!(text.contains("index newest 2026-10-26 age 23d\n"), "{text}");
    assert!(text.contains("warning: job index is 23 days old (warn after 7)\n"), "{text}");
    assert!(text.contains(REFRESH), "{text}");
    let v: serde_json::Value = serde_json::from_str(&index::format_index(&s, true, false)).unwrap();
    assert_eq!(v["age_days"], 23);
    assert_eq!(v["newest"], "2026-10-26");
    assert_eq!(v["stale"], true);
    assert_eq!(v["refresh"], REFRESH);
}

#[test]
fn an_empty_index_is_undated_and_not_a_warning() {
    let s = index::index_status("", "2026-11-18", INDEX_WARN_DAYS);
    assert_eq!(s.newest, None);
    assert_eq!(s.age_days, None);
    assert!(!s.stale);
    let text = index::format_index(&s, false, false);
    assert!(text.contains("index newest none age undated\n"), "{text}");
    assert!(!text.contains("warning:"), "{text}");
}

#[test]
fn an_ashby_url_names_the_public_board_and_the_page() {
    let (api, page) = index::ashby_read_urls(
        "https://jobs.ashbyhq.com/example-board/11111111-1111-4111-8111-111111111111/application?utm=1",
    )
    .unwrap();
    assert_eq!(api, "https://api.ashbyhq.com/posting-api/job-board/example-board");
    assert_eq!(page, "https://jobs.ashbyhq.com/example-board/11111111-1111-4111-8111-111111111111");
    let err = index::ashby_read_urls("11111111-1111-4111-8111-111111111111").unwrap_err();
    assert!(err.contains("--board"), "{err}");
    assert!(index::ashby_read_urls("https://jobs.example.test/board/1").is_err());
}

#[test]
fn posting_check_reports_listed_and_apply_page_from_a_fixture() {
    let url = "https://jobs.example.test/board/11111111-1111-4111-8111-111111111111/application";
    let open = index::posting_check(url, BOARD, APPLY_OPEN).unwrap();
    assert!(open.listed);
    assert_eq!(open.apply_status, "open");
    assert_eq!(index::format_posting(&open), "listed yes\napply open\n");

    let by_id = index::posting_check("11111111-1111-4111-8111-111111111111", BOARD, APPLY_CLOSED).unwrap();
    assert!(by_id.listed);
    assert_eq!(by_id.apply_status, "closed");

    let hidden = index::posting_check("22222222-2222-4222-8222-222222222222", BOARD, APPLY_OPEN).unwrap();
    assert!(!hidden.listed, "isListed false is not listed");

    let missing = index::posting_check("https://jobs.example.test/board/missing", BOARD, "").unwrap();
    assert!(!missing.listed);
    assert_eq!(missing.apply_status, "unknown");
}
