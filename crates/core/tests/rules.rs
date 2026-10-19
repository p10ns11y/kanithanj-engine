//! Ported from prototype tests/test_rules.py (9 cases).
use kanithanj_core::rules::{apply_hard_rules, DropReason, HistoryRow, Profile};
use kanithanj_core::sweep::Posting;

const NOW: &str = "2026-10-19T12:00:00+00:00";

fn post(id: &str, firm: &str, title: &str) -> Posting {
    Posting {
        posting_id: id.into(),
        firm: firm.into(),
        title: title.into(),
        open: true,
        work_permit: Some("yes".into()),
        published_at: Some("2026-10-18T00:00:00Z".into()),
        ..Posting::default()
    }
}
fn hist(firm: &str, title: &str, outcome: &str, at: &str) -> HistoryRow {
    HistoryRow { firm: firm.into(), title: title.into(), outcome: outcome.into(), at: at.into() }
}
fn prof() -> Profile {
    Profile { daily_cap: 3, ..Profile::default() }
}
fn only_drop(p: Posting, h: Vec<HistoryRow>) -> DropReason {
    let out = apply_hard_rules(&[p], &prof(), &h, NOW).unwrap();
    assert!(out.survivors.is_empty());
    out.drops[0].reason
}

#[test]
fn rule_ineligible() {
    let mut p = post("1", "A", "Engineer");
    p.work_permit = Some("no".into());
    assert_eq!(only_drop(p, vec![]), DropReason::Ineligible);
}
#[test]
fn rule_closed() {
    let mut p = post("1", "A", "Engineer");
    p.open = false;
    assert_eq!(only_drop(p, vec![]), DropReason::Closed);
}
#[test]
fn rule_stale() {
    let mut p = post("1", "A", "Engineer");
    p.published_at = Some("2026-09-01T00:00:00Z".into());
    assert_eq!(only_drop(p, vec![]), DropReason::Stale);
}
#[test]
fn rule_same_firm_reject() {
    let h = vec![hist("a", "Senior Engineer", "rejected", "2026-08-01T00:00:00Z")];
    assert_eq!(only_drop(post("1", "A", "Engineer"), h), DropReason::SameFirmReject);
}
#[test]
fn rule_duplicate() {
    let h = vec![hist("A", "Engineer", "applied", "2026-10-01T00:00:00Z")];
    assert_eq!(only_drop(post("1", "A", "Engineer"), h), DropReason::Duplicate);
}

#[test]
fn reject_outside_window_passes() {
    let h = vec![hist("A", "Engineer", "rejected", "2026-06-01T00:00:00Z")];
    assert_eq!(apply_hard_rules(&[post("1", "A", "Engineer")], &prof(), &h, NOW).unwrap().survivors.len(), 1);
}

#[test]
fn unknown_eligibility_surfaces_not_fails() {
    let mut p = post("1", "A", "Engineer");
    p.work_permit = Some("unknown".into());
    let out = apply_hard_rules(&[p], &prof(), &[], NOW).unwrap();
    assert_eq!(out.survivors.len(), 1);
    assert_eq!(out.notes[0].note, "eligibility unknown");
}

#[test]
fn cap_and_same_firm_guard_and_recency_order() {
    let mut a = post("a", "F1", "Engineer");
    a.published_at = Some("2026-10-10T00:00:00Z".into());
    let mut e = post("e", "F4", "Engineer");
    e.published_at = Some("2026-10-01T00:00:00Z".into());
    let ps = [a, post("b", "F2", "Engineer"), post("c", "F2", "Designer"), post("d", "F3", "Engineer"), e];
    let out = apply_hard_rules(&ps, &prof(), &[], NOW).unwrap();
    let ids: Vec<&str> = out.survivors.iter().map(|p| p.posting_id.as_str()).collect();
    assert_eq!(ids, ["b", "d", "a"]);
    let drops: Vec<(&str, DropReason)> = out.drops.iter().map(|d| (d.posting_id.as_str(), d.reason)).collect();
    assert_eq!(drops, [("c", DropReason::Duplicate), ("e", DropReason::DailyCap)]);
}

#[test]
fn pure() {
    let ps = [post("1", "A", "Engineer"), post("2", "B", "Engineer")];
    assert_eq!(apply_hard_rules(&ps, &prof(), &[], NOW), apply_hard_rules(&ps.clone(), &prof(), &[], NOW));
}
