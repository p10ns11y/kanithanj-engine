//! kanithanj-apply: local batch preview, signed approvals, and the executor gate.
//! Never submits anything itself; the live path is refused unless gate checks all pass.
use clap::{Parser, Subcommand};
use kanithanj_autoapply::{audit, command, gate, ledger, manifest, pack, preview};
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
        /// Company audits JSONL (else $KANITHANJ_AUDITS, else `ensembly apps audit status`)
        #[arg(long)]
        audits: Option<PathBuf>,
    },
    /// Sign a decisions file downloaded from the preview page (re-hashes every pack first)
    Sign {
        decisions: PathBuf,
        #[arg(long)]
        key: Option<PathBuf>,
        #[arg(long)]
        out: PathBuf,
        /// Company audits JSONL (else $KANITHANJ_AUDITS, else `ensembly apps audit status`)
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
        /// Company audits JSONL (else $KANITHANJ_AUDITS, else `ensembly apps audit status`)
        #[arg(long)]
        audits: Option<PathBuf>,
    },
    /// After a live submit only: re-gate (live) and append a submitted row via `ensembly apps append`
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
        /// Company audits JSONL (else $KANITHANJ_AUDITS, else `ensembly apps audit status`)
        #[arg(long)]
        audits: Option<PathBuf>,
    },
}

fn home() -> PathBuf {
    PathBuf::from(std::env::var("HOME").unwrap_or_else(|_| ".".into()))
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
/// Audit store: --audits JSONL, else $KANITHANJ_AUDITS, else the Ensembly CLI
/// ($KANITHANJ_ENSEMBLY_BIN or `ensembly` on PATH). Any failure later = fail closed.
fn audit_source(flag: Option<PathBuf>) -> Box<dyn audit::AuditSource> {
    match flag.or_else(|| std::env::var_os("KANITHANJ_AUDITS").map(PathBuf::from)) {
        Some(p) => Box::new(audit::jsonl(&p)),
        None => Box::new(audit::CliSource {
            bin: std::env::var_os("KANITHANJ_ENSEMBLY_BIN").map(PathBuf::from).unwrap_or_else(|| "ensembly".into()),
            store: std::env::var_os("KANITHANJ_AUDIT_STORE").map(PathBuf::from),
        }),
    }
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
    match Cli::parse().cmd {
        Cmd::Preview { roots, order, ledger, out, audits } => {
            let src = audit_source(audits);
            let packs = pack_dirs(&roots)?.iter().map(|d| pack::load(d)).collect::<Result<Vec<_>, _>>()?;
            let order = match order {
                Some(o) => {
                    preview::parse_order(&std::fs::read_to_string(&o).map_err(|e| format!("{}: {e}", o.display()))?)
                }
                None => vec![],
            };
            let (packs, missing) = preview::apply_order(packs, &order);
            let kills = kill_files(vec![]);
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
                })?;
                let (audit, audit_error) = match src.status(&p.audit_key(), t) {
                    Ok(i) => (i, None),
                    Err(e) => (
                        audit::Info {
                            verdict: audit::Verdict::Unaudited,
                            audited_at: None,
                            reasons: vec![],
                            evidence: vec![],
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
                cards.push(preview::Card { pack: p, rail, rail_ok, audit, audit_error });
            }
            let sm = preview::summary(&cards);
            std::fs::write(&out, preview::render(&cards, &missing, &t.format("%Y-%m-%dT%H:%M:%S%:z").to_string()))
                .map_err(|e| format!("{}: {e}", out.display()))?;
            println!(
                "preview: {} packs ({} approvable, {} flag, {} block, {} unaudited, {} stale, {} stopped by rails/ledger), {} order lines without a pack -> {}",
                sm.total, sm.approvable, sm.flag, sm.block, sm.unaudited, sm.stale, sm.rail_stopped, missing.len(), out.display()
            );
            Ok(0)
        }
        Cmd::Sign { decisions, key, out, audits } => {
            let src = audit_source(audits);
            let mut m = read_manifest(&decisions)?;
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
            manifest::check_audits(&m, src.as_ref(), now())?;
            let k = manifest::load_or_create_key(&key_path(key))?;
            manifest::sign(&mut m, &k);
            let json = serde_json::to_string_pretty(&m).map_err(|e| e.to_string())?;
            std::fs::write(&out, json + "\n").map_err(|e| format!("{}: {e}", out.display()))?;
            let n = m.entries.iter().filter(|e| e.decision == "approve").count();
            println!("signed: {n} approved, {} skipped -> {}", m.entries.len() - n, out.display());
            Ok(0)
        }
        Cmd::VerifyManifest { manifest: mp, key } => {
            let m = read_manifest(&mp)?;
            let kp = key_path(key);
            let k = std::fs::read(&kp).map_err(|e| format!("key {}: {e}", kp.display()))?;
            manifest::verify(&m, &k)?;
            println!("ok: signature valid, {} packs unchanged since approval", m.entries.len());
            Ok(0)
        }
        Cmd::Gate { pack, ledger, manifest: mp, key, kill, live, audits } => {
            let src = audit_source(audits);
            let m = mp.as_deref().map(read_manifest).transpose()?;
            let k = match &m {
                Some(_) => {
                    let kp = key_path(key);
                    Some(std::fs::read(&kp).map_err(|e| format!("key {}: {e}", kp.display()))?)
                }
                None => None,
            };
            let kills = kill_files(kill);
            let env = std::env::var(gate::LIVE_ENV).ok();
            let o = gate::check(&gate::Input {
                pack_dir: &pack,
                ledger: ledger.as_deref(),
                manifest: m.as_ref().zip(k.as_deref()),
                kill_files: &kills,
                now: now(),
                live_flag: live,
                live_env: env.as_deref(),
                audit: src.as_ref(),
            })?;
            bind_live_submit(live, o.ok, m.as_ref(), k.as_deref(), &o.pack_id)?;
            println!("{}", serde_json::to_string(&o).map_err(|e| e.to_string())?);
            Ok(if o.ok { 0 } else { 2 })
        }
        Cmd::Record { pack: pd, ledger: lp, manifest: mp, key, submit_time, ensembly_bin, audits } => {
            let src = audit_source(audits);
            let m = read_manifest(&mp)?;
            let kp = key_path(key);
            let k = std::fs::read(&kp).map_err(|e| format!("key {}: {e}", kp.display()))?;
            let env = std::env::var(gate::LIVE_ENV).ok();
            let kills = kill_files(vec![]);
            let o = gate::check(&gate::Input {
                pack_dir: &pd,
                ledger: Some(&lp),
                manifest: Some((&m, &k)),
                kill_files: &kills,
                now: now(),
                live_flag: true,
                live_env: env.as_deref(),
                audit: src.as_ref(),
            })?;
            if !o.ok {
                return Err(format!("record refused: {}", o.stops.join("; ")));
            }
            let p = pack::load(&pd)?;
            let _submit = live_approval(&m, &k, &p.id)?;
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
                },
            )?;
            print!("{out}");
            Ok(0)
        }
    }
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
