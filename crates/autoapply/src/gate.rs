//! One gate in front of every executor action. Dry-run: kill, ledger duplicate and rails must pass.
//! Live additionally needs KANITHANJ_LIVE_SUBMIT=1, the --live flag, an existing ledger file and
//! an approved, signed, unchanged manifest entry for this pack. Default is dry-run.
use crate::{ledger, manifest, pack, rails};
use chrono::{DateTime, FixedOffset};
use kanithanj_core::dedupe;
use std::path::{Path, PathBuf};

pub const LIVE_ENV: &str = "KANITHANJ_LIVE_SUBMIT";

pub struct Input<'a> {
    pub pack_dir: &'a Path,
    pub ledger: Option<&'a Path>,
    pub manifest: Option<(&'a manifest::Manifest, &'a [u8])>,
    pub kill_files: &'a [PathBuf],
    pub now: DateTime<FixedOffset>,
    pub live_flag: bool,
    /// Value of KANITHANJ_LIVE_SUBMIT (passed in so tests stay pure).
    pub live_env: Option<&'a str>,
    /// Company audit store; Err from it = stop (fail closed).
    pub audit: &'a dyn crate::audit::AuditSource,
    /// Live: token of the submit lock on the ledger (see lock.rs).
    pub lock_token: Option<&'a str>,
    /// ATS confirmation mail metadata (JSONL). A given file that cannot be read stops the gate.
    pub confirmations: Option<&'a Path>,
}

#[derive(Debug, serde::Serialize)]
pub struct Outcome {
    pub mode: &'static str,
    pub ok: bool,
    pub pack_id: String,
    pub company: String,
    pub link: String,
    pub stops: Vec<String>,
    pub notes: Vec<String>,
    /// Company audit store path the caller resolved (set by the binary).
    pub audit_store: String,
    /// Live only: the posting link of the approved, signed manifest entry. The filler must
    /// open exactly this posting's form.
    pub approved_link: Option<String>,
    /// Dry-run only: why the live gate would refuse this pack (the filler will not fill a real
    /// form while this is non-empty).
    pub live_blockers: Vec<String>,
}

pub fn check(i: &Input) -> Result<Outcome, String> {
    let p = pack::load(i.pack_dir)?;
    let mut stops = Vec::new();
    let mut notes = Vec::new();
    // try_exists: a path we cannot check (permissions, I/O error) counts as a kill file
    let killed = i.kill_files.iter().any(|k| k.try_exists().unwrap_or(true));
    let rows = ledger_rows(i.ledger, &mut notes)?;
    match ledger::admit_pack(&rows, &p.link) {
        Err(e) => stops.push(e),
        Ok(ledger::Admit::Supersede) => {
            notes.push(format!("supersedes the earlier live pack for {}", ledger::link_key(&p.link)))
        }
        Ok(ledger::Admit::New) => {}
    }
    stops.extend(pair_stops(i, &p)?);
    if let rails::Verdict::Stop(m) = rails::check(&ledger::sent_history(&rows), &p.company, i.now, killed) {
        stops.push(m);
    }
    // Company audit: re-checked at every gate; the reviewed tick only counts from an entry that
    // passed signature, approval, folder and content checks (never from an edited manifest).
    let verified = i.manifest.map(|(m, key)| manifest::approved_entry(m, key, &p));
    let entry = verified.as_ref().and_then(|r| r.as_ref().ok().copied());
    let live_blockers = if i.live_flag { Vec::new() } else { dry_live_blockers(&verified, &p) };
    domain_line(i.live_flag, &p, &mut stops, &mut notes);
    audit_stops(i, &p, entry, &mut stops);
    let approved_link = if i.live_flag {
        live_stops(i, &p, &mut stops)
    } else {
        not_approved_note(i, &p, &mut notes);
        None
    };
    Ok(Outcome {
        mode: if i.live_flag { "live" } else { "dry-run" },
        ok: stops.is_empty(),
        pack_id: p.id,
        company: p.company,
        link: p.link,
        stops,
        notes,
        audit_store: String::new(),
        approved_link,
        live_blockers,
    })
}

/// Same company + role check as the pack gate (core `dedupe::judge`): a repost or another
/// board's link for a pair already applied to stops here too.
fn pair_stops(i: &Input, p: &pack::Pack) -> Result<Vec<String>, String> {
    let read = |path: &Path| std::fs::read_to_string(path).map_err(|e| format!("read {}: {e}", path.display()));
    let ledger = match i.ledger {
        Some(l) if l.is_file() => dedupe::parse_ledger(&read(l)?)?,
        _ => vec![],
    };
    let confirmations = match i.confirmations {
        Some(c) => dedupe::parse_confirmations(&read(c)?)?,
        None => vec![],
    };
    let v = dedupe::judge(&dedupe::Query {
        company: &p.company,
        role: &p.role,
        evergreen: false,
        ledger: &ledger,
        confirmations: &confirmations,
    });
    Ok(v.blocks
        .iter()
        .map(|b| format!("already applied: {} / {} ({}, {} on {})", p.company, p.role, b.reason, b.source, b.date))
        .collect())
}

fn ledger_rows(l: Option<&Path>, notes: &mut Vec<String>) -> Result<Vec<ledger::Row>, String> {
    match l {
        Some(l) if l.is_file() => ledger::read(l),
        Some(l) => {
            notes.push(format!("ledger {} not found: no history", l.display()));
            Ok(vec![])
        }
        None => {
            notes.push("no ledger given: no history".into());
            Ok(vec![])
        }
    }
}

/// Dry-run: why the live gate would refuse this pack.
fn dry_live_blockers(verified: &Option<Result<&manifest::Entry, String>>, p: &pack::Pack) -> Vec<String> {
    let mut b = Vec::new();
    match verified {
        None => b.push("no signed manifest".to_string()),
        Some(Err(e)) => b.push(e.clone()),
        Some(Ok(_)) => {}
    }
    if p.domain.is_none() {
        b.push("PACK.md has no 'Domain:' line".into());
    }
    b
}

fn domain_line(live: bool, p: &pack::Pack, stops: &mut Vec<String>, notes: &mut Vec<String>) {
    if p.domain.is_some() {
        return;
    }
    let m = "PACK.md has no 'Domain:' line: company audit looked up by name only";
    if live {
        stops.push(format!("live refused: {m}"));
    } else {
        notes.push(m.into());
    }
}

fn audit_stops(i: &Input, p: &pack::Pack, entry: Option<&manifest::Entry>, stops: &mut Vec<String>) {
    let info = match i.audit.status(&p.audit_key(), i.now) {
        Err(e) => return stops.push(format!("company audit store: {e}")),
        Ok(info) => info,
    };
    if let Some(d) = &p.domain {
        if let Err(e) = crate::audit::org_binding(d, &p.link, info.apply_url.as_deref()) {
            stops.push(format!("audit binding: {e}"));
        }
    }
    if let Err(e) = crate::audit::allows(&info, entry.is_some_and(|e| e.flags_reviewed)) {
        return stops.push(e);
    }
    if let (true, Some(e)) = (i.live_flag, entry) {
        if let Err(err) = manifest::check_entry_audit(e, i.audit, i.now) {
            stops.push(format!("live refused: {err}"));
        }
    }
}

/// Live: env flag, ledger lock, signed approval. Returns the approved posting link.
fn live_stops(i: &Input, p: &pack::Pack, stops: &mut Vec<String>) -> Option<String> {
    if i.live_env != Some("1") {
        stops.push(format!("live refused: {LIVE_ENV}=1 is not set"));
    }
    match i.ledger {
        Some(l) if l.is_file() => {
            if let Err(e) = crate::lock::holds(l, i.lock_token.unwrap_or("")) {
                stops.push(format!("live refused: {e}"));
            }
        }
        _ => stops.push("live refused: ledger file must exist".into()),
    }
    let Some((m, key)) = i.manifest else {
        stops.push("live refused: no signed manifest".into());
        return None;
    };
    match manifest::approved_entry(m, key, p) {
        Ok(e) => Some(crate::ledger::link_key(&e.link)),
        Err(e) => {
            stops.push(format!("live refused: {e}"));
            None
        }
    }
}

fn not_approved_note(i: &Input, p: &pack::Pack, notes: &mut Vec<String>) {
    if let Some((m, key)) = i.manifest {
        if let Err(e) = manifest::approved_entry(m, key, p) {
            notes.push(format!("not approved for live: {e}"));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::audit::tests::{info, Fake};
    use crate::audit::Verdict;

    struct Fx {
        _d: tempfile::TempDir,
        pack: PathBuf,
        ledger: PathBuf,
        kill: PathBuf,
        m: manifest::Manifest,
        key: Vec<u8>,
        audit: Fake,
        token: String,
    }
    fn fx(ledger_text: &str, decision: &str) -> Fx {
        let d = tempfile::tempdir().unwrap();
        let pack = pack::tests::fixture_pack(d.path(), "acme", "Acme");
        let ledger = d.path().join("ledger.jsonl");
        std::fs::write(&ledger, ledger_text).unwrap();
        let p = pack::load(&pack).unwrap();
        let key = b"k".repeat(32);
        let mut m = manifest::Manifest {
            version: 1,
            created_at: "2026-10-27T08:00:00+01:00".into(),
            entries: vec![manifest::Entry {
                pack_id: p.id,
                pack_dir: pack.display().to_string(),
                company: p.company,
                role: p.role,
                link: p.link,
                decision: decision.into(),
                pack_sha256: p.sha256,
                audit_verdict: "pass".into(),
                audited_at: Some("2026-10-27T01:00:00+01:00".into()),
                flags_reviewed: false,
            }],
            signature: None,
        };
        manifest::sign(&mut m, &key);
        let audit = Fake([("Acme".to_string(), info(Verdict::Pass))].into_iter().collect(), false);
        let token = crate::lock::acquire(&ledger, "test").unwrap();
        Fx { kill: d.path().join("KILL"), _d: d, pack, ledger, m, key, audit, token }
    }
    fn input<'a>(f: &'a Fx, kills: &'a [PathBuf], live: bool, env: Option<&'a str>) -> Input<'a> {
        Input {
            pack_dir: &f.pack,
            ledger: Some(&f.ledger),
            manifest: Some((&f.m, &f.key)),
            kill_files: kills,
            now: DateTime::parse_from_rfc3339("2026-10-27T10:00:00+01:00").unwrap(),
            live_flag: live,
            live_env: env,
            audit: &f.audit,
            lock_token: Some(&f.token),
            confirmations: None,
        }
    }

    #[test]
    fn dry_run_clear_passes() {
        let f = fx("", "approve");
        let o = check(&input(&f, &[], false, None)).unwrap();
        assert_eq!(o.mode, "dry-run");
        assert!(o.ok, "{:?}", o.stops);
    }

    #[test]
    fn kill_file_stops_dry_run_too() {
        let f = fx("", "approve");
        std::fs::write(&f.kill, "").unwrap();
        let k = [f.kill.clone()];
        let o = check(&input(&f, &k, false, None)).unwrap();
        assert!(!o.ok && o.stops.iter().any(|s| s.contains("kill")), "{:?}", o.stops);
    }

    #[test]
    fn a_second_prepared_pack_supersedes_instead_of_adding_another() {
        let f = fx(
            r#"{"company":"Acme","role":"Earlier","link":"https://jobs.ashbyhq.com/acme/0000-1111","status":"prepared","submit_time":null,"cv_version":"v1"}"#,
            "approve",
        );
        let o = check(&input(&f, &[], false, None)).unwrap();
        assert!(o.ok, "{:?}", o.stops);
        assert!(o.notes.iter().any(|n| n.contains("supersedes")), "{:?}", o.notes);
    }

    #[test]
    fn duplicate_in_ledger_stops() {
        let f = fx(
            r#"{"company":"Acme","role":"x","link":"https://jobs.ashbyhq.com/acme/0000-1111","status":"interview","submit_time":"2026-10-20T10:00:00+02:00","cv_version":"v1"}"#,
            "approve",
        );
        let o = check(&input(&f, &[], false, None)).unwrap();
        assert!(!o.ok && o.stops.iter().any(|s| s.contains("duplicate")), "{:?}", o.stops);
    }

    #[test]
    fn same_company_and_role_on_another_link_stops() {
        let f = fx(
            r#"{"company":"Acme","role":"Senior Product Engineer","link":"https://jobs.example.test/acme/repost-1","status":"submitted","submit_time":"2026-10-20T10:00:00+02:00","cv_version":"v1"}"#,
            "approve",
        );
        let o = check(&input(&f, &[], false, None)).unwrap();
        assert!(!o.ok && o.stops.iter().any(|s| s.contains("already applied")), "{:?}", o.stops);
    }

    #[test]
    fn a_confirmation_for_the_same_pair_stops() {
        let f = fx("", "approve");
        let c = f.ledger.with_file_name("confirmations.jsonl");
        std::fs::write(&c, r#"{"company":"Acme","role":"Senior Product Engineer","ats":"ashby","received":"2026-10-20","message_id":"msg-synthetic-1"}"#).unwrap();
        let mut i = input(&f, &[], false, None);
        i.confirmations = Some(&c);
        let o = check(&i).unwrap();
        assert!(!o.ok && o.stops.iter().any(|s| s.contains("already applied")), "{:?}", o.stops);
    }

    #[test]
    fn live_refused_without_env_or_flag_or_approval() {
        let f = fx("", "approve");
        let o = check(&input(&f, &[], true, None)).unwrap();
        assert!(!o.ok && o.stops.iter().any(|s| s.contains(LIVE_ENV)), "{:?}", o.stops);
        let o = check(&input(&f, &[], true, Some("0"))).unwrap();
        assert!(!o.ok);
        let s = fx("", "skip");
        let o = check(&input(&s, &[], true, Some("1"))).unwrap();
        assert!(!o.ok && o.stops.iter().any(|s| s.contains("skip")), "{:?}", o.stops);
        let mut no_m = input(&f, &[], true, Some("1"));
        no_m.manifest = None;
        assert!(!check(&no_m).unwrap().ok);
        let mut no_l = input(&f, &[], true, Some("1"));
        no_l.ledger = None;
        assert!(!check(&no_l).unwrap().ok);
    }

    #[test]
    fn live_ok_only_when_all_three_hold() {
        let mut f = fx("", "approve");
        set_domain(&mut f, "acme.example");
        let o = check(&input(&f, &[], true, Some("1"))).unwrap();
        assert_eq!(o.mode, "live");
        assert!(o.ok, "{:?}", o.stops);
        std::fs::write(
            f.pack.join("PACK.md"),
            "# Acme - Senior Product Engineer\nApply: https://jobs.ashbyhq.com/acme/0000-1111/application\n",
        )
        .unwrap();
        let o = check(&input(&f, &[], true, Some("1"))).unwrap();
        assert!(!o.ok && o.stops.iter().any(|s| s.contains("changed")), "{:?}", o.stops);
    }

    fn with_audit(f: &mut Fx, v: Option<Verdict>, broken: bool) {
        f.audit = Fake(v.map(|v| ("Acme".to_string(), info(v))).into_iter().collect(), broken);
    }

    #[test]
    fn audit_block_unaudited_stale_stop_both_modes() {
        for v in [Some(Verdict::Block), None, Some(Verdict::Stale)] {
            let mut f = fx("", "approve");
            with_audit(&mut f, v, false);
            let o = check(&input(&f, &[], false, None)).unwrap();
            assert!(!o.ok && o.stops.iter().any(|s| s.contains("company audit")), "{v:?} {:?}", o.stops);
            let o = check(&input(&f, &[], true, Some("1"))).unwrap();
            assert!(!o.ok, "{v:?}");
        }
    }

    #[test]
    fn audit_store_unreadable_stops() {
        let mut f = fx("", "approve");
        with_audit(&mut f, None, true);
        let o = check(&input(&f, &[], false, None)).unwrap();
        assert!(!o.ok && o.stops.iter().any(|s| s.contains("unreadable")), "{:?}", o.stops);
    }

    #[test]
    fn flag_without_reviewed_tick_stops_with_tick_passes_dry_run() {
        let mut f = fx("", "approve");
        with_audit(&mut f, Some(Verdict::Flag), false);
        assert!(!check(&input(&f, &[], false, None)).unwrap().ok);
        f.m.entries[0].audit_verdict = "flag".into();
        f.m.entries[0].flags_reviewed = true;
        manifest::sign(&mut f.m, &f.key);
        let o = check(&input(&f, &[], false, None)).unwrap();
        assert!(o.ok, "{:?}", o.stops);
    }

    #[test]
    fn live_refused_when_audit_changed_since_approval() {
        // approved as pass at 01:00; store now has a newer pass at a different time -> re-approve
        let mut f = fx("", "approve");
        let mut i = info(Verdict::Pass);
        i.audited_at = Some("2026-10-27T09:00:00+01:00".into());
        f.audit = Fake([("Acme".to_string(), i)].into_iter().collect(), false);
        let o = check(&input(&f, &[], true, Some("1"))).unwrap();
        assert!(!o.ok && o.stops.iter().any(|s| s.contains("changed")), "{:?}", o.stops);
    }

    #[test]
    fn live_refused_for_same_basename_in_another_dir() {
        // review #1: /a/acme approved must not let /b/acme through (same id, same or other content)
        let f = fx("", "approve");
        let other_root = f._d.path().join("b");
        let same = pack::tests::fixture_pack(&other_root, "acme", "Acme");
        let mut i = input(&f, &[], true, Some("1"));
        i.pack_dir = &same;
        let o = check(&i).unwrap();
        assert!(!o.ok && o.stops.iter().any(|s| s.contains("different pack folder")), "{:?}", o.stops);
        std::fs::write(
            same.join("PACK.md"),
            "# Acme - Other Role\nApply: https://jobs.ashbyhq.com/other/9/application\n",
        )
        .unwrap();
        let o = check(&i).unwrap();
        assert!(!o.ok && o.stops.iter().any(|s| s.contains("different pack folder")), "{:?}", o.stops);
    }

    #[test]
    fn live_refused_when_manifest_has_duplicate_pack_ids() {
        let mut f = fx("", "approve");
        let dup = f.m.entries[0].clone();
        f.m.entries.push(dup);
        manifest::sign(&mut f.m, &f.key);
        let o = check(&input(&f, &[], true, Some("1"))).unwrap();
        assert!(!o.ok && o.stops.iter().any(|s| s.contains("duplicate pack_id")), "{:?}", o.stops);
    }

    fn set_domain(f: &mut Fx, domain: &str) {
        let md = std::fs::read_to_string(f.pack.join("PACK.md")).unwrap();
        std::fs::write(f.pack.join("PACK.md"), md.replace("Location:", &format!("Domain: {domain}\nLocation:")))
            .unwrap();
        let p = pack::load(&f.pack).unwrap();
        f.m.entries[0].pack_sha256 = p.sha256;
        manifest::sign(&mut f.m, &f.key);
        f.audit = Fake([(domain.to_string(), info(Verdict::Pass))].into_iter().collect(), false);
    }

    #[test]
    fn live_requires_a_domain_line_bound_to_the_apply_link() {
        // review #7: no Domain: line -> name lookup only -> not enough for live
        let f = fx("", "approve");
        let o = check(&input(&f, &[], true, Some("1"))).unwrap();
        assert!(!o.ok && o.stops.iter().any(|s| s.contains("Domain:")), "{:?}", o.stops);
        // Domain of another (passing) company on this pack's Ashby board -> refused in both modes
        let mut f = fx("", "approve");
        set_domain(&mut f, "trusted.example");
        for live in [false, true] {
            let o = check(&input(&f, &[], live, Some("1"))).unwrap();
            assert!(!o.ok && o.stops.iter().any(|s| s.contains("does not match")), "{live} {:?}", o.stops);
        }
        let mut f = fx("", "approve");
        set_domain(&mut f, "acme.example");
        let o = check(&input(&f, &[], true, Some("1"))).unwrap();
        assert!(o.ok, "{:?}", o.stops);
    }

    #[test]
    fn live_needs_the_submit_lock_token() {
        let mut f = fx("", "approve");
        set_domain(&mut f, "acme.example");
        let mut i = input(&f, &[], true, Some("1"));
        i.lock_token = None;
        let o = check(&i).unwrap();
        assert!(!o.ok && o.stops.iter().any(|s| s.contains("submit lock")), "{:?}", o.stops);
        i.lock_token = Some("not-the-token");
        assert!(!check(&i).unwrap().ok);
    }

    #[test]
    fn live_outcome_carries_the_approved_link() {
        let mut f = fx("", "approve");
        set_domain(&mut f, "acme.example");
        f.m.entries[0].link = "https://jobs.ashbyhq.com/acme/0000-1111".into();
        manifest::sign(&mut f.m, &f.key);
        let o = check(&input(&f, &[], true, Some("1"))).unwrap();
        assert_eq!(o.approved_link.as_deref(), Some("https://jobs.ashbyhq.com/acme/0000-1111"), "{:?}", o.stops);
        assert!(check(&input(&f, &[], false, None)).unwrap().approved_link.is_none());
    }

    #[test]
    fn dry_run_honours_flags_reviewed_only_from_a_verified_entry() {
        // review #12: an edited (signature-broken) manifest claiming the tick must not pass
        let mut f = fx("", "approve");
        with_audit(&mut f, Some(Verdict::Flag), false);
        f.m.entries[0].audit_verdict = "flag".into();
        f.m.entries[0].flags_reviewed = true; // edited after signing: signature now wrong
        let o = check(&input(&f, &[], false, None)).unwrap();
        assert!(!o.ok && o.stops.iter().any(|s| s.contains("reviewed")), "{:?}", o.stops);
    }

    #[test]
    fn dry_run_lists_what_live_would_refuse() {
        // review #12: the filler must not fill a real form the live gate would refuse
        let f = fx("", "approve");
        let mut i = input(&f, &[], false, None);
        i.manifest = None;
        let o = check(&i).unwrap();
        assert!(o.ok, "dry-run itself still passes: {:?}", o.stops);
        assert!(o.live_blockers.iter().any(|s| s.contains("Domain:")), "{:?}", o.live_blockers);
        assert!(o.live_blockers.iter().any(|s| s.contains("manifest")), "{:?}", o.live_blockers);
        let mut f = fx("", "approve");
        set_domain(&mut f, "acme.example");
        assert!(check(&input(&f, &[], false, None)).unwrap().live_blockers.is_empty());
    }

    #[cfg(unix)]
    #[test]
    fn unreadable_kill_path_counts_as_killed() {
        // review #20: exists() said false on permission errors (fail open)
        use std::os::unix::fs::PermissionsExt;
        let f = fx("", "approve");
        let locked = f._d.path().join("locked");
        std::fs::create_dir(&locked).unwrap();
        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o000)).unwrap();
        let k = [locked.join("KILL")];
        let o = check(&input(&f, &k, false, None)).unwrap();
        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o700)).unwrap();
        assert!(!o.ok && o.stops.iter().any(|s| s.contains("kill")), "{:?}", o.stops);
    }
}
