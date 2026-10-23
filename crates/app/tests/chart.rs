use kanithanj_app::{bundled, chart::Chart};
use serde_json::json;

fn all(_: &str) -> bool {
    true
}

fn go(c: &Chart, evs: &[&str], g: fn(&str) -> bool) -> Vec<String> {
    let mut s = c.initial(json!({}));
    for e in evs {
        if let Some(st) = c.send(&s, e, &mut |n| g(n)).unwrap() {
            s = st.after;
        }
    }
    s.value
}

#[test]
fn app_starts_in_every_region() {
    let c = bundled("app").unwrap();
    assert_eq!(
        c.initial(json!({})).value,
        ["app.Session.booting", "app.Nav.first_run", "app.Mode.normal", "app.Command.idle"]
    );
}

#[test]
fn guarded_fallback_picks_recovering_after_a_crash() {
    let c = bundled("app").unwrap();
    assert!(go(&c, &["BOOT"], |_| false).contains(&"app.Session.recovering".to_string()));
    assert!(go(&c, &["BOOT"], all).contains(&"app.Session.ready".to_string()));
    assert!(go(&c, &["BOOT", "REPLAY.OK"], |g| g == "leaseHeldElsewhere").contains(&"app.Session.readonly".to_string()));
    // tier 3: takeover needs a key or click
    assert!(go(&c, &["BOOT", "REPLAY.FAIL", "TAKEOVER"], |_| false).contains(&"app.Session.readonly".to_string()));
}

#[test]
fn deep_history_returns_to_the_same_screen_and_step() {
    let c = bundled("app").unwrap();
    let v = go(&c, &["FIRST_RUN.DONE", "NAV.OPEN", "NAV.PACK", "HELP"], all);
    assert!(v.contains(&"app.Nav.help".to_string()));
    let v = go(&c, &["FIRST_RUN.DONE", "NAV.OPEN", "NAV.PACK", "HELP", "HELP.CLOSE"], all);
    assert!(v.contains(&"app.Nav.main.today.pack".to_string()), "{v:?}");
    // history default: closing help never opened from main goes to main's initial
    let v = go(&c, &["FIRST_RUN.DONE", "NAV.SETTINGS", "HELP", "HELP.CLOSE"], all);
    assert!(v.contains(&"app.Nav.main.settings".to_string()), "{v:?}");
}

#[test]
fn shallow_history_reenters_the_child_at_its_initial() {
    let c = bundled("queue").unwrap();
    let v = go(&c, &["OPEN", "EDIT", "VALUE.SET", "COMPARE", "BACK"], all);
    assert_eq!(v, ["queue.reviewing.readback"]);
    let v = go(&c, &["OPEN", "COMPARE", "BACK"], all);
    assert_eq!(v, ["queue.reviewing.viewing"]);
    assert_eq!(go(&c, &["OPEN", "EDIT", "VALUE.SET"], |_| true), ["queue.reviewing.readback"]);
    assert_eq!(go(&c, &["OPEN", "EDIT", "VALUE.SET"], |g| g != "fromVoice"), ["queue.reviewing.viewing"]);
}

#[test]
fn parent_transitions_and_child_targets() {
    let c = bundled("app").unwrap();
    let v = go(&c, &["FIRST_RUN.DONE", "NAV.OPEN", "NAV.TODAY"], all);
    assert!(v.contains(&"app.Nav.main.today.list".to_string()));
    let v = go(&c, &["CMD.KEY", "CMD.PLAN", "CMD.CANCEL"], all);
    assert!(v.contains(&"app.Command.idle".to_string()));
}

#[test]
fn claim_never_comes_back_from_rejected() {
    let c = bundled("claim").unwrap();
    assert_eq!(go(&c, &["EVIDENCE.ADDED", "VERIFY"], |_| false), ["claim.check"]);
    assert_eq!(go(&c, &["EVIDENCE.ADDED", "VERIFY", "REOPEN"], all), ["claim.check"]);
    assert_eq!(go(&c, &["EVIDENCE.ADDED", "REJECT", "EVIDENCE.ADDED", "VERIFY"], all), ["claim.rejected"]);
}

#[test]
fn unhandled_event_returns_none_and_guards_are_reported() {
    let c = bundled("claim").unwrap();
    let s = c.initial(json!({}));
    assert!(c.send(&s, "VERIFY", &mut |_| true).unwrap().is_none());
    let s = c.send(&s, "EVIDENCE.ADDED", &mut |_| true).unwrap().unwrap().after;
    let st = c.send(&s, "VERIFY", &mut |_| true).unwrap().unwrap();
    assert_eq!(st.guards.get("hasEvidence"), Some(&true));
}

#[test]
fn actions_run_exit_transition_entry_in_order() {
    let c = Chart::from_json(&json!({
        "id": "t", "initial": "a",
        "states": {
            "a": { "exit": "xa", "on": { "GO": { "target": "b", "actions": ["t1"] } } },
            "b": { "entry": ["eb"], "initial": "c", "states": { "c": { "entry": "ec" } } }
        }
    }))
    .unwrap();
    let st = c.send(&c.initial(json!({})), "GO", &mut |_| true).unwrap().unwrap();
    assert_eq!(st.actions, ["xa", "t1", "eb", "ec"]);
    assert_eq!(st.after.value, ["t.b.c"]);
}

#[test]
fn bad_charts_are_refused() {
    assert!(Chart::from_json(&json!({"initial": "a"})).is_err());
    assert!(Chart::from_json(&json!({"id": "t", "states": {"a": {}}})).is_err());
    assert!(Chart::from_json(&json!({"id": "t", "initial": "z", "states": {"a": {}}})).is_err());
    assert!(Chart::from_json(&json!({"id": "t", "initial": "a", "states": {"a": {"on": {"X": "nope"}}}})).is_err());
    assert!(Chart::from_json(&json!({"id": "t", "type": "weird"})).is_err());
    assert!(Chart::from_json(&json!({"id": "t", "initial": "a", "states": {"a": {"on": {"X": "#t.a"}}}})).is_ok());
}

#[test]
fn reset_region_restarts_mode_only() {
    let c = bundled("app").unwrap();
    let mut s = c.initial(json!({}));
    for e in ["FIRST_RUN.DONE", "NAV.OPEN", "MODE.INSERT"] {
        s = c.send(&s, e, &mut |_| true).unwrap().unwrap().after;
    }
    let r = c.reset_region(&s, "app.Mode").unwrap();
    assert!(r.value.contains(&"app.Mode.normal".to_string()));
    assert!(r.value.contains(&"app.Nav.main.today.posting".to_string()));
}
