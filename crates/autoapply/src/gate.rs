//! One gate in front of every executor action. Dry-run: kill, ledger duplicate and rails must pass.
//! Live additionally needs KANITHANJ_LIVE_SUBMIT=1, the --live flag, an existing ledger file and
//! an approved, signed, unchanged manifest entry for this pack. Default is dry-run.
use crate::{ledger, manifest, pack, rails};
use chrono::{DateTime, FixedOffset};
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
}

pub fn check(i: &Input) -> Result<Outcome, String> {
    let p = pack::load(i.pack_dir)?;
    let mut stops = Vec::new();
    let mut notes = Vec::new();
    let killed = i.kill_files.iter().any(|k| k.exists());
    let rows = match i.ledger {
        Some(l) if l.is_file() => ledger::read(l)?,
        Some(l) => {
            notes.push(format!("ledger {} not found: no history", l.display()));
            vec![]
        }
        None => {
            notes.push("no ledger given: no history".into());
            vec![]
        }
    };
    if let Err(e) = ledger::check_not_duplicate(&rows, &p.link) {
        stops.push(e);
    }
    if let rails::Verdict::Stop(m) = rails::check(&ledger::sent_history(&rows), &p.company, i.now, killed) {
        stops.push(m);
    }
    let live = i.live_flag;
    if live {
        if i.live_env != Some("1") {
            stops.push(format!("live refused: {LIVE_ENV}=1 is not set"));
        }
        if !i.ledger.is_some_and(Path::is_file) {
            stops.push("live refused: ledger file must exist".into());
        }
        match i.manifest {
            None => stops.push("live refused: no signed manifest".into()),
            Some((m, key)) => {
                if let Err(e) = manifest::approved_entry(m, key, &p.id) {
                    stops.push(format!("live refused: {e}"));
                }
            }
        }
    } else if let Some((m, key)) = i.manifest {
        if let Err(e) = manifest::approved_entry(m, key, &p.id) {
            notes.push(format!("not approved for live: {e}"));
        }
    }
    Ok(Outcome {
        mode: if live { "live" } else { "dry-run" },
        ok: stops.is_empty(),
        pack_id: p.id,
        company: p.company,
        link: p.link,
        stops,
        notes,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Fx {
        _d: tempfile::TempDir,
        pack: PathBuf,
        ledger: PathBuf,
        kill: PathBuf,
        m: manifest::Manifest,
        key: Vec<u8>,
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
            }],
            signature: None,
        };
        manifest::sign(&mut m, &key);
        Fx { kill: d.path().join("KILL"), _d: d, pack, ledger, m, key }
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
    fn duplicate_in_ledger_stops() {
        let f = fx(
            r#"{"company":"Acme","role":"x","link":"https://jobs.ashbyhq.com/acme/0000-1111","status":"interview","submit_time":"2026-10-20T10:00:00+02:00","cv_version":"v1"}"#,
            "approve",
        );
        let o = check(&input(&f, &[], false, None)).unwrap();
        assert!(!o.ok && o.stops.iter().any(|s| s.contains("duplicate")), "{:?}", o.stops);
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
        let f = fx("", "approve");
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
}
