//! kanithanj-apply: local batch preview, signed approvals, and the executor gate.
//! Never submits anything itself; the live path is refused unless gate checks all pass.
use clap::{Parser, Subcommand};
use kanithanj_autoapply::{audit, command, confirm, gate, ledger, lock, manifest, pack, preview};
use std::path::{Path, PathBuf};

#[derive(Parser)]
#[command(
    name = "kanithanj-apply",
    about = "Local batch preview, signed approvals and executor gate (dry-run by default)"
)]
struct Cli {
    #[command(subcommand)]
    cmd: Cmd,
}

#[derive(Subcommand)]
enum Cmd {
    /// Write one self-contained preview HTML for every pack under the roots
    Preview {
        /// Folder holding pack folders (each with PACK.md); repeatable
        #[arg(long = "pack-root", required = true)]
        roots: Vec<PathBuf>,
        /// Submit-order markdown (orders packs, adds the "needs" note)
        #[arg(long)]
        order: Option<PathBuf>,
        /// Ensembly ledger JSONL (for duplicate + rails status)
        #[arg(long)]
        ledger: Option<PathBuf>,
        #[arg(long)]
        out: PathBuf,
        /// Company audits JSONL (else $KANITHANJ_AUDITS / $KANITHANJ_AUDIT_STORE; none = refuse)
        #[arg(long)]
        audits: Option<PathBuf>,
        /// Earlier approvals (signed manifest or downloaded decisions): cards whose pack changed
        /// since are marked stale and cannot be approved on this page
        #[arg(long)]
        manifest: Option<PathBuf>,
    },
    /// Sign a decisions file downloaded from the preview page (re-hashes every pack first)
    Sign {
        decisions: PathBuf,
        #[arg(long)]
        key: Option<PathBuf>,
        #[arg(long)]
        out: PathBuf,
        /// Company audits JSONL (else $KANITHANJ_AUDITS / $KANITHANJ_AUDIT_STORE; none = refuse)
        #[arg(long)]
        audits: Option<PathBuf>,
    },
    /// Check signature and that no pack changed after approval
    VerifyManifest {
        manifest: PathBuf,
        #[arg(long)]
        key: Option<PathBuf>,
    },
    /// Gate one pack: prints JSON, exit 0 = go, exit 2 = stop. Dry-run unless --live
    Gate {
        #[arg(long)]
        pack: PathBuf,
        #[arg(long)]
        ledger: Option<PathBuf>,
        #[arg(long)]
        manifest: Option<PathBuf>,
        #[arg(long)]
        key: Option<PathBuf>,
        /// Extra kill-switch files (defaults always checked: ~/.kanithanj/KILL, /workspace/ops/kanithanj/STOP)
        #[arg(long)]
        kill: Vec<PathBuf>,
        #[arg(long)]
        live: bool,
        /// Company audits JSONL (else $KANITHANJ_AUDITS / $KANITHANJ_AUDIT_STORE; none = refuse)
        #[arg(long)]
        audits: Option<PathBuf>,
        /// Live: token from `lock acquire` on the same ledger
        #[arg(long)]
        lock_token: Option<String>,
    },
    /// Add a `Domain:` line to each pack's PACK.md from its apply link + the audit store (one JSON
    /// line per pack). Dry run unless --write; re-running changes nothing
    AddDomainLines {
        #[arg(long = "pack-root", required = true)]
        roots: Vec<PathBuf>,
        #[arg(long)]
        audits: Option<PathBuf>,
        #[arg(long)]
        write: bool,
        /// Copy each PACK.md here (absolute path kept) before changing it
        #[arg(long)]
        backup: Option<PathBuf>,
    },
    /// Submit lock on a ledger (one live run at a time): `acquire` prints a token, `release` frees it
    Lock {
        #[arg(value_parser = ["acquire", "release"])]
        action: String,
        #[arg(long)]
        ledger: PathBuf,
        #[arg(long)]
        token: Option<String>,
    },
    /// After a live submit only: verify signature + approve decision, then append a submitted row via `ensembly apps append`
    Record {
        #[arg(long)]
        pack: PathBuf,
        #[arg(long)]
        ledger: PathBuf,
        #[arg(long)]
        manifest: PathBuf,
        #[arg(long)]
        key: Option<PathBuf>,
        #[arg(long)]
        submit_time: String,
        #[arg(long, default_value = "ensembly")]
        ensembly_bin: PathBuf,
        /// Token of the submit lock if a run holds it (the filler passes it); else record takes
        /// the lock itself for the append
        #[arg(long)]
        lock_token: Option<String>,
    },
}

/// HOME must be set and absolute: kill file and key paths hang off it (never the working dir).
fn home() -> PathBuf {
    match std::env::var_os("HOME").map(PathBuf::from) {
        Some(h) if h.is_absolute() => h,
        _ => {
            eprintln!("HOME is unset or not absolute: refusing to run (kill switch and key paths depend on it)");
            std::process::exit(1);
        }
    }
}
fn key_path(k: Option<PathBuf>) -> PathBuf {
    k.unwrap_or_else(|| home().join(".kanithanj/approval.key"))
}
fn kill_files(extra: Vec<PathBuf>) -> Vec<PathBuf> {
    let mut v = vec![home().join(".kanithanj/KILL"), PathBuf::from("/workspace/ops/kanithanj/STOP")];
    v.extend(extra);
    v
}
fn read_manifest(p: &Path) -> Result<manifest::Manifest, String> {
    let t = std::fs::read_to_string(p).map_err(|e| format!("{}: {e}", p.display()))?;
    serde_json::from_str(&t).map_err(|e| format!("{}: {e}", p.display()))
}
/// The one audit-store resolution used by every subcommand (see audit::resolve_store).
fn audit_store(flag: Option<PathBuf>) -> Result<audit::Store, String> {
    audit::resolve_store(flag, &|k| std::env::var(k).ok())
}
/// Gate flavour: an unresolvable store becomes a gate stop (JSON out, exit 2), not a crash.
fn audit_source(flag: Option<PathBuf>) -> (Box<dyn audit::AuditSource>, String) {
    match audit_store(flag) {
        Ok(st) => (Box::new(audit::jsonl(&st.path)), st.path.display().to_string()),
        Err(e) => (Box::new(audit::Unavailable(e)), "none".into()),
    }
}

/// Who confirms a `sign`: a person at /dev/tty. Only a `test-only-confirm` build with a
/// non-default --key may take the typed line from $KANITHANJ_TEST_ONLY_CONFIRM.
fn confirm_source(non_default_key: bool) -> Result<Box<dyn confirm::Confirm>, String> {
    #[cfg(feature = "test-only-confirm")]
    if let Ok(t) = std::env::var("KANITHANJ_TEST_ONLY_CONFIRM") {
        if !non_default_key {
            return Err("KANITHANJ_TEST_ONLY_CONFIRM needs --key <a test key> (never the real key)".into());
        }
        return Ok(Box::new(confirm::TestOnlyEnv(t)));
    }
    let _ = non_default_key;
    Ok(Box::new(confirm::Tty))
}

fn now() -> chrono::DateTime<chrono::FixedOffset> {
    chrono::Local::now().fixed_offset()
}

/// Live path only: build `Command::Submit` from the verified manifest entry.
fn live_approval(manifest: &manifest::Manifest, key: &[u8], pack_id: &str) -> Result<command::Command, String> {
    let approval = command::SignedApprovalId::from_manifest(manifest, key, pack_id)?;
    if !command::submit_reachable(command::EntryPoint::ApplyCli, Some(&approval)) {
        return Err("submit is not reachable from the apply CLI".into());
    }
    Ok(command::Command::Submit(approval))
}

fn bind_live_submit(
    live: bool,
    ok: bool,
    manifest: Option<&manifest::Manifest>,
    key: Option<&[u8]>,
    pack_id: &str,
) -> Result<(), String> {
    if !live || !ok {
        return Ok(());
    }
    let (manifest, key) = manifest.zip(key).ok_or_else(|| "live refused: no signed manifest".to_string())?;
    let _submit = live_approval(manifest, key, pack_id)?;
    Ok(())
}

fn pack_dirs(roots: &[PathBuf]) -> Result<Vec<PathBuf>, String> {
    let mut out = Vec::new();
    for r in roots {
        if r.join("PACK.md").is_file() {
            out.push(r.clone());
            continue;
        }
        let mut ds: Vec<PathBuf> = std::fs::read_dir(r)
            .map_err(|e| format!("{}: {e}", r.display()))?
            .filter_map(|e| e.ok().map(|e| e.path()))
            .filter(|p| p.join("PACK.md").is_file())
            .collect();
        ds.sort();
        out.extend(ds);
    }
    Ok(out)
}

fn run() -> Result<i32, String> {
    let cli = Cli::parse();
    let _ = home(); // refuse early when HOME is unset
    match cli.cmd {
        c @ Cmd::Preview { .. } => cmd_preview(c),
        c @ Cmd::Sign { .. } => cmd_sign(c),
        Cmd::VerifyManifest { manifest: mp, key } => {
            let m = read_manifest(&mp)?;
            let kp = key_path(key);
            let k = manifest::load_key(&kp)?;
            manifest::verify(&m, &k)?;
            println!("ok: signature valid, {} packs unchanged since approval", m.entries.len());
            Ok(0)
        }
        Cmd::Gate { pack, ledger, manifest: mp, key, kill, live, audits, lock_token } => {
            let (src, store_label) = audit_source(audits);
            let m = mp.as_deref().map(read_manifest).transpose()?;
            let k = match &m {
                Some(_) => {
                    let kp = key_path(key);
                    Some(manifest::load_key(&kp)?)
                }
                None => None,
            };
            let kills = kill_files(kill);
            let env = std::env::var(gate::LIVE_ENV).ok();
            let confirmations = confirmations_path();
            let o = gate::check(&gate::Input {
                pack_dir: &pack,
                ledger: ledger.as_deref(),
                manifest: m.as_ref().zip(k.as_deref()),
                kill_files: &kills,
                now: now(),
                live_flag: live,
                live_env: env.as_deref(),
                audit: src.as_ref(),
                lock_token: lock_token.as_deref(),
                confirmations: confirmations.as_deref(),
            })?;
            let mut o = o;
            o.audit_store = store_label;
            bind_live_submit(live, o.ok, m.as_ref(), k.as_deref(), &o.pack_id)?;
            println!("{}", serde_json::to_string(&o).map_err(|e| e.to_string())?);
            Ok(if o.ok { 0 } else { 2 })
        }
        Cmd::AddDomainLines { roots, audits, write, backup } => {
            let st = audit_store(audits)?;
            eprintln!("audit store: {}", st.path.display());
            if write && backup.is_none() {
                return Err("--write needs --backup <dir>".into());
            }
            let src = audit::jsonl(&st.path);
            let t = now();
            for d in pack_dirs(&roots)? {
                let o = kanithanj_autoapply::domainline::apply(&d, &src, t, write, backup.as_deref())?;
                println!("{}", serde_json::to_string(&o).map_err(|e| e.to_string())?);
            }
            Ok(0)
        }
        Cmd::Lock { action, ledger, token } => {
            if action == "acquire" {
                println!("{}", lock::acquire(&ledger, &now().to_rfc3339())?);
            } else {
                lock::release(&ledger, token.as_deref().unwrap_or(""))?;
                eprintln!("released {}", lock::lock_path(&ledger)?.display());
            }
            Ok(0)
        }
        c @ Cmd::Record { .. } => cmd_record(c),
    }
}

/// ATS confirmation metadata from $KANITHANJ_CONFIRMATIONS, as the pack gate reads it.
fn confirmations_path() -> Option<PathBuf> {
    std::env::var_os("KANITHANJ_CONFIRMATIONS").filter(|v| !v.is_empty()).map(PathBuf::from)
}

fn cmd_preview(c: Cmd) -> Result<i32, String> {
    let Cmd::Preview { roots, order, ledger, out, audits, manifest: prior } = c else { unreachable!() };
    let prior = prior.as_deref().map(read_manifest).transpose()?;
    let st = audit_store(audits)?;
    let src: Box<dyn audit::AuditSource> = Box::new(audit::jsonl(&st.path));
    let store_label = st.path.display().to_string();
    let packs = pack_dirs(&roots)?.iter().map(|d| pack::load(d)).collect::<Result<Vec<_>, _>>()?;
    let order = match order {
        Some(o) => preview::parse_order(&std::fs::read_to_string(&o).map_err(|e| format!("{}: {e}", o.display()))?),
        None => vec![],
    };
    let (packs, missing) = preview::apply_order(packs, &order);
    let kills = kill_files(vec![]);
    let confirmations = confirmations_path();
    let t = now();
    let mut cards = Vec::new();
    for p in packs {
        let g = gate::check(&gate::Input {
            pack_dir: &p.dir,
            ledger: ledger.as_deref(),
            manifest: None,
            kill_files: &kills,
            now: t,
            live_flag: false,
            live_env: None,
            audit: src.as_ref(),
            lock_token: None,
            confirmations: confirmations.as_deref(),
        })?;
        let (audit, audit_error) = match src.status(&p.audit_key(), t) {
            Ok(i) => (i, None),
            Err(e) => (
                audit::Info {
                    verdict: audit::Verdict::Unaudited,
                    audited_at: None,
                    reasons: vec![],
                    evidence: vec![],
                    apply_url: None,
                },
                Some(e),
            ),
        };
        // the gate's audit stop is shown as the audit badge, not as a rail chip
        let rail_stops: Vec<&String> = g.stops.iter().filter(|x| !x.contains("company audit")).collect();
        let rail_ok = rail_stops.is_empty();
        let rail = if rail_ok {
            "ready".to_string()
        } else {
            rail_stops.iter().map(|x| preview::short_rail(x)).collect::<Vec<_>>().join(" · ")
        };
        let approval = prior.as_ref().and_then(|m| preview::approval_for(&p, m));
        cards.push(preview::Card { pack: p, rail, rail_ok, audit, audit_error, approval });
    }
    let sm = preview::summary(&cards);
    std::fs::write(
        &out,
        preview::render(&cards, &missing, &t.format("%Y-%m-%dT%H:%M:%S%:z").to_string(), &store_label),
    )
    .map_err(|e| format!("{}: {e}", out.display()))?;
    println!(
        "preview: {} packs ({} approvable, {} flag, {} block, {} unaudited, {} stale, {} stopped by rails/ledger), {} changed since approval, {} order lines without a pack -> {} (audit store: {})",
        sm.total, sm.approvable, sm.flag, sm.block, sm.unaudited, sm.stale, sm.rail_stopped, sm.changed, missing.len(), out.display(), store_label
    );
    Ok(0)
}

fn cmd_sign(c: Cmd) -> Result<i32, String> {
    let Cmd::Sign { decisions, key, out, audits } = c else { unreachable!() };
    let st = audit_store(audits)?;
    eprintln!("audit store: {}", st.path.display());
    let src = audit::jsonl(&st.path);
    let mut m = read_manifest(&decisions)?;
    manifest::check_unique_ids(&m)?;
    for e in &m.entries {
        if !matches!(e.decision.as_str(), "approve" | "skip") {
            return Err(format!("pack {}: decision must be approve or skip", e.pack_id));
        }
        let now = pack::hash_dir(Path::new(&e.pack_dir))?;
        if now != e.pack_sha256 {
            return Err(format!("pack {} changed since the preview: regenerate and re-approve", e.pack_id));
        }
    }
    // the page is not trusted: re-check every approved company audit against the store now
    manifest::check_audits(&m, &src, now())?;
    let explicit_key = key.is_some();
    let kp = key_path(key);
    let mut confirm = confirm_source(explicit_key && kp != key_path(None))?;
    confirm.present()?; // before touching or creating the key
    let k = manifest::load_or_create_key(&kp)?;
    confirm::sign_confirmed(&mut m, &k, confirm.as_mut())?;
    let json = serde_json::to_string_pretty(&m).map_err(|e| e.to_string())?;
    std::fs::write(&out, json + "\n").map_err(|e| format!("{}: {e}", out.display()))?;
    let n = m.entries.iter().filter(|e| e.decision == "approve").count();
    println!("signed: {n} approved, {} skipped -> {}", m.entries.len() - n, out.display());
    Ok(0)
}

fn cmd_record(c: Cmd) -> Result<i32, String> {
    let Cmd::Record { pack: pd, ledger: lp, manifest: mp, key, submit_time, ensembly_bin, lock_token } = c else {
        unreachable!()
    };
    // The form is already submitted: verify only the signature and the approve decision,
    // then always append (a refusal here would leave a sent application unrecorded).
    let m = read_manifest(&mp)?;
    let kp = key_path(key);
    let k = manifest::load_key(&kp)?;
    manifest::approved_for_record(&m, &k, &pd).map_err(|e| format!("record refused: {e}"))?;
    let p = pack::load(&pd)?;
    // under the ledger lock: the caller's (token) or our own for just this append
    let own = match lock_token.as_deref() {
        Some(t) => {
            lock::holds(&lp, t).map_err(|e| format!("record refused: {e}"))?;
            None
        }
        None => Some(lock::acquire(&lp, &now().to_rfc3339()).map_err(|e| format!("record refused: {e}"))?),
    };
    let release = |own: &Option<String>| {
        if let Some(t) = own {
            let _ = lock::release(&lp, t);
        }
    };
    let rows = ledger::read(&lp).inspect_err(|_| release(&own))?;
    if ledger::check_not_duplicate(&rows, &p.link).is_err() {
        release(&own);
        return Err(format!("record refused: {} is already recorded in the ledger", ledger::link_key(&p.link)));
    }
    let out = ledger::append_submitted(
        &ensembly_bin,
        &lp,
        &ledger::AppendRow {
            company: &p.company,
            role: &p.role,
            link: &p.link,
            apply_url: p.apply_url.as_deref(),
            submit_time: &submit_time,
            cv_version: &p.cv_version,
            run_id: None,
        },
    );
    release(&own);
    let out = out?;
    print!("{out}");
    Ok(0)
}

fn main() {
    match run() {
        Ok(code) => std::process::exit(code),
        Err(e) => {
            eprintln!("{e}");
            std::process::exit(1);
        }
    }
}
