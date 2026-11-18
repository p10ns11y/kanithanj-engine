//! Index age and posting-check. Same text from the CLI and MCP. No network.
use kanithanj_cli::mcp::{allow_set, mcp_line};
use kanithanj_cli::run;
use serde_json::{json, Value};

const JOBS: &str = "{\"url\":\"https://jobs.example.test/new\",\"title\":\"Platform Engineer\",\"published_at\":\"2026-10-26T00:00:00Z\"}\n";
const BOARD: &str = r#"{"jobs":[{"id":"11111111-1111-4111-8111-111111111111","title":"Platform Engineer","jobUrl":"https://jobs.example.test/board/11111111-1111-4111-8111-111111111111","isListed":true}]}"#;
const APPLY: &str = "<main><form class=\"application-form\"></form></main>";

#[test]
fn cli_and_mcp_print_the_same_index_age_and_refresh_warning() {
    let d = tempfile::tempdir().unwrap();
    let jobs = d.path().join("jobs.jsonl");
    std::fs::write(&jobs, JOBS).unwrap();
    let jobs_s = jobs.to_str().unwrap();
    let cli = run(&["kanithanj", "--now", "2026-11-18T12:00:00Z", "index", "--jobs", jobs_s, "--refresh"]).unwrap();
    assert!(cli.contains("refresh\n"), "{cli}");
    assert!(cli.contains("index newest 2026-10-26 age 23d\n"), "{cli}");
    assert!(cli.contains("warning: job index is 23 days old (warn after 7)\n"), "{cli}");
    assert!(cli.contains("POST /api/refresh"), "{cli}");

    let line = json!({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"index","arguments":{"jobs":jobs_s,"today":"2026-11-18"}}}).to_string();
    let r = mcp_line(d.path(), &allow_set(&[]).unwrap(), &line).unwrap();
    let mcp = r["result"]["content"][0]["text"].as_str().unwrap();
    let want = run(&["kanithanj", "index", "--jobs", jobs_s, "--today", "2026-11-18"]).unwrap();
    assert_eq!(mcp, want, "MCP index text is the CLI text");
    assert!(mcp.contains("age 23d"), "{mcp}");
    assert!(mcp.contains("warning: job index is 23 days old (warn after 7)"), "{mcp}");
}

#[test]
fn posting_check_reports_listed_and_apply_from_files() {
    let d = tempfile::tempdir().unwrap();
    let board = d.path().join("board.json");
    let apply = d.path().join("apply.html");
    std::fs::write(&board, BOARD).unwrap();
    std::fs::write(&apply, APPLY).unwrap();
    let url = "11111111-1111-4111-8111-111111111111";
    let cli = run(&[
        "kanithanj",
        "posting-check",
        "--url",
        url,
        "--board",
        board.to_str().unwrap(),
        "--apply",
        apply.to_str().unwrap(),
    ])
    .unwrap();
    assert_eq!(cli, "listed yes\napply open\n");

    let line = json!({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"posting_check","arguments":{"url":url,"board":board.to_str().unwrap(),"apply":apply.to_str().unwrap()}}}).to_string();
    let r = mcp_line(d.path(), &allow_set(&[]).unwrap(), &line).unwrap();
    assert_eq!(r["result"]["isError"], false);
    assert_eq!(r["result"]["content"][0]["text"], cli);
}

#[test]
fn a_non_ashby_url_does_not_fetch() {
    let err = run(&["kanithanj", "posting-check", "--url", "https://jobs.example.test/board/1"]).unwrap_err();
    assert!(err.contains("--board"), "{err}");
    assert!(!err.to_lowercase().contains("curl"), "{err}");
}

#[test]
fn index_json_is_the_same_age() {
    let d = tempfile::tempdir().unwrap();
    let jobs = d.path().join("jobs.jsonl");
    std::fs::write(&jobs, JOBS).unwrap();
    let out =
        run(&["kanithanj", "index", "--jobs", jobs.to_str().unwrap(), "--today", "2026-11-18", "--json"]).unwrap();
    let v: Value = serde_json::from_str(&out).unwrap();
    assert_eq!(v["age_days"], 23);
    assert_eq!(v["newest"], "2026-10-26");
    assert_eq!(v["stale"], true);
}
