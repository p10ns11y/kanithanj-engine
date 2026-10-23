use kanithanj_app::{
    bundled,
    profile::{month, slug},
    store::Store,
    CHARTS,
};
use serde_json::json;
use std::path::{Path, PathBuf};

fn fx(p: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../contract/fixtures/profile").join(p)
}

fn open(p: &Path) -> Store {
    Store::open(p, "laptop-1", CHARTS.iter().map(|(id, _)| bundled(id).unwrap()).collect()).unwrap()
}

fn status(s: &Store, id: &str) -> String {
    let v = s.profile_view().unwrap();
    v["entities"]
        .as_array()
        .unwrap()
        .iter()
        .flat_map(|g| g["claims"].as_array().unwrap().clone())
        .find(|c| c["id"] == id)
        .unwrap()["status"]
        .as_str()
        .unwrap()
        .to_string()
}

#[test]
fn dates_and_slugs() {
    assert_eq!(month("Apr 2019").unwrap(), "2019-04");
    assert_eq!(month("july 2020").unwrap(), "2020-07");
    assert_eq!(month("2019").unwrap(), "2019");
    assert_eq!(month(" ").unwrap(), "");
    assert!(month("Foo 2020").is_err());
    assert!(month("10/2020").is_err());
    assert_eq!(slug("Bluefjord AB / R&D"), "bluefjord-ab-r-d");
}

#[test]
fn csv_handles_quotes_and_newlines() {
    let rows = kanithanj_app::csv::parse("a,b\r\n\"x, \"\"y\"\"\",\"1\n2\"\n\n");
    assert_eq!(rows, vec![vec!["a", "b"], vec!["x, \"y\"", "1\n2"]]);
    let rec = kanithanj_app::csv::records("Name,Other\nTS\n");
    assert_eq!(rec[0].0, 1);
    assert_eq!(rec[0].1["Other"], "");
    assert!(kanithanj_app::csv::records("").is_empty());
}

#[test]
fn imports_enter_as_check_and_are_idempotent() {
    let dir = tempfile::tempdir().unwrap();
    let mut s = open(&dir.path().join("k.db"));
    assert_eq!(s.import_linkedin(&fx("linkedin")).unwrap(), 18, "3 roles x 4 + 6 skills");
    assert_eq!(s.import_linkedin(&fx("linkedin")).unwrap(), 0);
    assert_eq!(s.import_github(&fx("github-repos.json")).unwrap(), 5, "forks and archived repos skipped");
    let v = s.profile_view().unwrap();
    assert_eq!(v["counts"], json!({"check": 23}));
    assert!(v["entities"]
        .as_array()
        .unwrap()
        .iter()
        .all(|g| !g["subject"].as_str().unwrap().contains("someone-elses")));
    // two Bluefjord roles stay separate (team lead first, then senior engineer)
    let roles: Vec<String> = v["entities"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|g| g["kind"] == "role")
        .map(|g| g["subject"].as_str().unwrap().to_string())
        .collect();
    assert!(roles.contains(&"role:bluefjord-ab:engineering-team-lead:2019-04".to_string()));
    assert!(roles.contains(&"role:bluefjord-ab:senior-software-engineer:2020-07".to_string()));
    let ev = &v["entities"]
        .as_array()
        .unwrap()
        .iter()
        .find(|g| g["subject"] == "role:northwind-labs:frontend-engineer:2016-03")
        .unwrap()["claims"][0]["evidence"][0];
    assert_eq!(ev["locator"], "Positions.csv row 3");
    // check claims score 0: nothing is exported yet
    assert_eq!(s.export_verified().unwrap(), json!({"roles": [], "skills": [], "pending_check": 23}));
    assert!(s.import_linkedin(&fx("nope")).is_err());
}

#[test]
fn verify_reject_reopen_and_correct() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("k.db");
    let mut s = open(&db);
    s.import_linkedin(&fx("linkedin")).unwrap();
    s.import_github(&fx("github-repos.json")).unwrap();
    let r = "role:bluefjord-ab:senior-software-engineer:2020-07";
    for p in ["company", "title", "start", "end"] {
        assert_eq!(s.claim_event(&format!("{r}:{p}"), "VERIFY").unwrap().as_deref(), Some("verified"));
    }
    assert_eq!(s.claim_event("skill:graphql:declared", "REJECT").unwrap().as_deref(), Some("rejected"));
    assert_eq!(s.claim_event("skill:graphql:declared", "VERIFY").unwrap(), None, "rejected never comes back");
    s.claim_event("skill:rust:declared", "VERIFY").unwrap();
    assert_eq!(s.claim_event("skill:rust:declared", "REOPEN").unwrap().as_deref(), Some("check"));
    s.claim_event("project:tiny-sqlite-log:language", "VERIFY").unwrap();
    let new = s.correct("skill:react:declared", "React 18").unwrap();
    assert_eq!(status(&s, "skill:react:declared"), "superseded");
    assert_eq!(status(&s, &new), "verified");
    let ex = s.export_verified().unwrap();
    assert_eq!(
        ex["roles"],
        json!([{"company": "Bluefjord AB", "end": "2022-02", "start": "2020-07", "title": "Senior Software Engineer"}])
    );
    assert_eq!(ex["skills"], json!([{"name": "React 18", "tier": "declared"}, {"name": "Rust", "tier": "proven"}]));
    s.close().unwrap();
    // restart: statuses come back and every claim chart replays to its snapshot
    let s = open(&db);
    assert_eq!(status(&s, "skill:graphql:declared"), "rejected");
    for (id, _, _, snap) in s.instances().unwrap() {
        assert_eq!(s.replay(&id).unwrap(), snap, "{id}");
    }
}

#[test]
fn first_run_guards_follow_the_data() {
    let dir = tempfile::tempdir().unwrap();
    let mut s = open(&dir.path().join("k.db"));
    let g = s.first_run_guards().unwrap();
    assert!(!g["atLeastOneSourceParsed"] && !g["minProfileVerified"] && !g["prefsComplete"]);
    s.import_linkedin(&fx("linkedin")).unwrap();
    s.import_github(&fx("github-repos.json")).unwrap();
    assert!(s.first_run_guards().unwrap()["atLeastOneSourceParsed"]);
    let r = "role:bluefjord-ab:engineering-team-lead:2019-04";
    for p in ["company", "title", "start"] {
        s.claim_event(&format!("{r}:{p}"), "VERIFY").unwrap();
    }
    for k in ["typescript", "react", "rust", "accessibility"] {
        s.claim_event(&format!("skill:{k}:declared"), "VERIFY").unwrap();
    }
    assert!(!s.first_run_guards().unwrap()["minProfileVerified"], "four skills is not enough");
    s.claim_event("project:statechart-lab:language", "VERIFY").unwrap();
    assert!(!s.first_run_guards().unwrap()["minProfileVerified"], "TypeScript twice counts once");
    s.claim_event("skill:xstate:declared", "VERIFY").unwrap();
    assert!(s.first_run_guards().unwrap()["minProfileVerified"]);
    s.set_pref("work_rights", "SE").unwrap();
    assert!(!s.first_run_guards().unwrap()["prefsComplete"]);
    s.set_pref("salary_floor", "700000 SEK").unwrap();
    s.set_pref("salary_floor", "720000 SEK").unwrap();
    assert!(s.first_run_guards().unwrap()["prefsComplete"]);
}

#[test]
fn first_run_chart_walks_to_done() {
    let c = bundled("first_run").unwrap();
    let mut st = c.initial(json!({}));
    let ok = |_: &str| true;
    for ev in [
        "START",
        "CONSENT.LOCAL_ONLY",
        "LINKEDIN.ADD",
        "LINKEDIN.PARSE",
        "LINKEDIN.FAIL",
        "LINKEDIN.RETRY",
        "LINKEDIN.DONE",
    ] {
        st = c.send(&st, ev, &mut |n| ok(n)).unwrap().unwrap().after;
    }
    assert_eq!(st.value, ["first_run.sources.linkedin.parsed", "first_run.sources.github.none"]);
    assert!(c.send(&st, "SOURCES.NEXT", &mut |_| false).unwrap().is_none());
    for ev in
        ["SOURCES.NEXT", "BUILD.NEXT", "BUILD.NEXT", "BUILD.NEXT", "PROFILE.CONFIRMED", "PREF.DONE", "SKIP_LABELS"]
    {
        st = c.send(&st, ev, &mut |n| ok(n)).unwrap().unwrap().after;
    }
    assert_eq!(st.value, ["first_run.done"]);
}

#[test]
fn interrupted_import_resumes_and_rejected_stays_rejected() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("k.db");
    let fx = fx("linkedin");
    let mut st = open(&db);
    let n = st.import_linkedin(&fx).unwrap();
    assert!(n > 0);
    st.close().unwrap();
    // Simulate a crash between the claim insert and its chart step.
    let c = rusqlite::Connection::open(&db).unwrap();
    c.execute("UPDATE claim SET status='missing' WHERE id='skill:rust:declared'", []).unwrap();
    c.execute("DELETE FROM transition_log WHERE instance='claim:skill:rust:declared'", []).unwrap();
    c.execute("DELETE FROM chart_instance WHERE id='claim:skill:rust:declared'", []).unwrap();
    drop(c);
    let mut st = open(&db);
    assert_eq!(st.claim_event("skill:react:declared", "REJECT").unwrap().as_deref(), Some("rejected"));
    assert_eq!(st.import_linkedin(&fx).unwrap(), 1);
    assert_eq!(st.import_linkedin(&fx).unwrap(), 0);
    assert_eq!(status(&st, "skill:rust:declared"), "check");
    assert_eq!(status(&st, "skill:react:declared"), "rejected");
    assert_eq!(st.import_linkedin(&fx).unwrap(), 0);
    assert_eq!(status(&st, "skill:react:declared"), "rejected");
}
