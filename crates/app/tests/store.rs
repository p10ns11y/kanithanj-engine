use kanithanj_app::{bundled, store::Store, CHARTS};
use serde_json::json;
use std::path::Path;

fn open(p: &Path) -> Store {
    let charts = CHARTS.iter().map(|(id, _)| bundled(id).unwrap()).collect();
    Store::open(p, "laptop-1", charts).unwrap()
}

#[test]
fn state_is_restored_after_a_restart() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("kanithanj.db");
    let mut s = open(&db);
    assert!(s.was_clean(), "a new file counts as clean");
    s.ensure("app", "app", json!({"focus": null})).unwrap();
    for ev in ["BOOT", "FIRST_RUN.DONE", "NAV.OPEN", "NAV.PACK", "MODE.INSERT", "HELP"] {
        s.send("app", ev, json!({"last": ev}), &mut |_| true).unwrap().unwrap();
    }
    s.save_draft("pack:p7:letter", Some("app"), "Dear synthetic team").unwrap();
    s.record_action(
        "app",
        &json!({"verb": "shortlist", "posting": "p7"}),
        &json!({"verb": "unshortlist", "posting": "p7"}),
    )
    .unwrap();
    let before = s.snapshot("app").unwrap().unwrap();
    s.close().unwrap();

    let mut s = open(&db);
    assert!(s.was_clean());
    let back = s.snapshot("app").unwrap().unwrap();
    assert_eq!(back, before);
    assert_eq!(back.context["last"], "HELP");
    assert_eq!(s.replay("app").unwrap(), back);
    assert_eq!(s.draft("pack:p7:letter").unwrap(), Some(("Dear synthetic team".into(), 1)));
    assert_eq!(s.undo("app").unwrap(), Some(json!({"verb": "unshortlist", "posting": "p7"})));
    assert_eq!(s.undo("app").unwrap(), None);
    // Mode always restarts in normal; the restore itself is logged and replayable.
    let r = s.restore("app", &["app.Mode"]).unwrap();
    assert!(r.value.contains(&"app.Mode.normal".to_string()));
    assert!(r.value.contains(&"app.Nav.help".to_string()));
    assert_eq!(s.replay("app").unwrap(), r);
    assert_eq!(s.seq("app").unwrap(), 7);
    // and history survives too: closing help lands on the pack screen
    s.send("app", "HELP.CLOSE", json!({}), &mut |_| true).unwrap().unwrap();
    assert!(s.snapshot("app").unwrap().unwrap().value.contains(&"app.Nav.main.today.pack".to_string()));
    let unchanged = s.restore("app", &["app.Mode"]).unwrap();
    assert_eq!(s.seq("app").unwrap(), 8, "a no-op restore logs nothing: {unchanged:?}");
    s.close().unwrap();
}

#[test]
fn unclean_shutdown_is_detected() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("k.db");
    let s = open(&db);
    drop(s); // no close(): like a crash
    let s = open(&db);
    assert!(!s.was_clean());
    s.close().unwrap();
    assert!(open(&db).was_clean());
}

#[test]
fn unhandled_events_change_and_log_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let mut s = open(&dir.path().join("k.db"));
    s.ensure("c1", "claim", json!({})).unwrap();
    assert!(s.send("c1", "VERIFY", json!({}), &mut |_| true).unwrap().is_none());
    assert_eq!(s.seq("c1").unwrap(), 0);
    // ensure() on an existing instance keeps it as it is
    s.send("c1", "EVIDENCE.ADDED", json!({}), &mut |_| true).unwrap();
    assert_eq!(s.ensure("c1", "claim", json!({})).unwrap().value, ["claim.check"]);
    assert!(s.send("nope", "X", json!({}), &mut |_| true).is_err());
    assert!(s.ensure("x", "unknown", json!({})).is_err());
}

#[test]
fn guard_results_are_replayed_as_recorded() {
    let dir = tempfile::tempdir().unwrap();
    let mut s = open(&dir.path().join("k.db"));
    s.ensure("app", "app", json!({})).unwrap();
    s.send("app", "BOOT", json!({}), &mut |_| false).unwrap();
    s.send("app", "REPLAY.OK", json!({}), &mut |g| g == "leaseHeldElsewhere").unwrap();
    let snap = s.snapshot("app").unwrap().unwrap();
    assert!(snap.value.contains(&"app.Session.readonly".to_string()));
    assert_eq!(s.replay("app").unwrap(), snap);
}

#[test]
fn newer_schema_is_refused() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("k.db");
    open(&db).close().unwrap();
    let c = rusqlite::Connection::open(&db).unwrap();
    c.pragma_update(None, "user_version", 99).unwrap();
    drop(c);
    let charts = CHARTS.iter().map(|(id, _)| bundled(id).unwrap()).collect();
    assert!(Store::open(&db, "laptop-1", charts).err().unwrap().contains("newer"));
}

#[test]
fn drafts_count_versions_and_wal_full_is_set() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("k.db");
    let mut s = open(&db);
    assert_eq!(s.save_draft("cmd", None, ":ste").unwrap(), 1);
    assert_eq!(s.save_draft("cmd", None, ":steer more Rust").unwrap(), 2);
    assert_eq!(s.draft("cmd").unwrap().unwrap().0, ":steer more Rust");
    assert_eq!(s.draft("none").unwrap(), None);
    assert_eq!(s.schema_version().unwrap(), 6);
    s.close().unwrap();
    let c = rusqlite::Connection::open(&db).unwrap();
    let mode: String = c.query_row("PRAGMA journal_mode", [], |r| r.get(0)).unwrap();
    assert_eq!(mode, "wal");
}
