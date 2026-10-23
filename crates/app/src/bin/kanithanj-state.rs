//! kanithanj-state: drive and inspect persisted statecharts in a local SQLite file.
//!   kanithanj-state <db> show
//!   kanithanj-state <db> send <instance> <chart> <EVENT> [guard=true ...]
//!   kanithanj-state <db> check          (snapshot == replay for every instance)
//!   kanithanj-state <db> drive <n>      (cycle synthetic events; used by the kill -9 test)
//!   kanithanj-state <db> import-linkedin <export-dir> | import-github <repos.json>
//!   kanithanj-state <db> profile | export | claim <id> <EVENT> | correct <id> <value> | pref <key> <value>
//!   kanithanj-state <db> first-run <EVENT>   (guards read from the database)
//! Never submits anything; it only moves chart state.
use kanithanj_app::{bundled, store::Store, CHARTS};
use serde_json::json;
use std::collections::BTreeMap;
use std::path::Path;

fn open(db: &str) -> Result<Store, String> {
    let charts = CHARTS.iter().map(|(id, _)| bundled(id)).collect::<Result<Vec<_>, _>>()?;
    Store::open(Path::new(db), "laptop-1", charts)
}

const CYCLE: [&str; 12] = [
    "CMD.KEY",
    "CMD.PLAN",
    "PLAN.READY",
    "CHECK.DONE",
    "READBACK.YES",
    "CMD.APPLIED",
    "NAV.OPEN",
    "NAV.PACK",
    "HELP",
    "HELP.CLOSE",
    "NAV.BACK",
    "NAV.BACK",
];

fn arg(args: &[String], i: usize) -> Result<&str, String> {
    args.get(i).map(String::as_str).ok_or_else(|| format!("missing argument {i}"))
}

fn run(args: &[String]) -> Result<String, String> {
    let db = args.first().ok_or("usage: kanithanj-state <db> <show|send|check|drive>")?;
    let mut st = open(db)?;
    let out = match args.get(1).map(String::as_str) {
        Some("show") => {
            let mut o = format!("schema v{}  clean_shutdown_before_open={}\n", st.schema_version()?, st.was_clean());
            for (id, chart, seq, s) in st.instances()? {
                o += &format!("{id:<14} {chart:<6} seq={seq:<5} {}\n", s.value.join("  "));
                for (k, v) in &s.history {
                    o += &format!("{:<14} history {k} -> {}\n", "", v.join(", "));
                }
            }
            o
        }
        Some("send") => {
            let (inst, chart, ev) = match &args[2..] {
                [a, b, c, ..] => (a, b, c),
                _ => return Err("send <instance> <chart> <EVENT> [guard=true ...]".into()),
            };
            let g: BTreeMap<String, bool> =
                args[5..].iter().filter_map(|x| x.split_once('=').map(|(k, v)| (k.to_string(), v == "true"))).collect();
            st.ensure(inst, chart, json!({}))?;
            match st.send(inst, ev, json!({}), &mut |n| g.get(n).copied().unwrap_or(false))? {
                Some(s) => format!("{} -> {}\n", s.before.join("  "), s.after.value.join("  ")),
                None => format!("{ev}: not handled in this state (nothing saved)\n"),
            }
        }
        Some("check") => {
            let mut o = String::new();
            for (id, _, seq, s) in st.instances()? {
                let r = st.replay(&id)?;
                if r != s {
                    return Err(format!("{id}: snapshot differs from replay at seq {seq}"));
                }
                o += &format!("{id} ok seq={seq}\n");
            }
            o
        }
        Some("drive") => {
            let n: usize = args.get(2).and_then(|x| x.parse().ok()).unwrap_or(100);
            st.ensure("app", "app", json!({}))?;
            st.send("app", "BOOT", json!({}), &mut |_| true)?;
            st.send("app", "FIRST_RUN.DONE", json!({}), &mut |_| true)?;
            for i in 0..n {
                let ev = CYCLE[i % CYCLE.len()];
                st.send("app", ev, json!({ "tick": i }), &mut |g| g != "needsReadback" || i.is_multiple_of(2))?;
                st.save_draft("cmdline", Some("app"), &format!(":steer synthetic {i}"))?;
            }
            format!("drove {n}\n")
        }
        Some("import-linkedin") => format!("{} claims added\n", st.import_linkedin(Path::new(arg(args, 2)?))?),
        Some("import-github") => format!("{} claims added\n", st.import_github(Path::new(arg(args, 2)?))?),
        Some("profile") => serde_json::to_string_pretty(&st.profile_view()?).map_err(|e| e.to_string())? + "\n",
        Some("export") => serde_json::to_string_pretty(&st.export_verified()?).map_err(|e| e.to_string())? + "\n",
        Some("claim") => match st.claim_event(arg(args, 2)?, arg(args, 3)?)? {
            Some(s) => format!("{s}\n"),
            None => return Err(format!("{} not allowed for {}", arg(args, 3)?, arg(args, 2)?)),
        },
        Some("correct") => format!("{}\n", st.correct(arg(args, 2)?, arg(args, 3)?)?),
        Some("pref") => {
            st.set_pref(arg(args, 2)?, arg(args, 3)?)?;
            "ok\n".into()
        }
        Some("first-run") => {
            let g = st.first_run_guards()?;
            st.ensure("first_run", "first_run", json!({}))?;
            match st.send("first_run", arg(args, 2)?, json!({}), &mut |n| g.get(n).copied().unwrap_or(false))? {
                Some(s) => format!("{}\n", s.after.value.join("  ")),
                None => return Err(format!("{} not allowed now (guards: {g:?})", arg(args, 2)?)),
            }
        }
        _ => return Err("usage: kanithanj-state <db> <show|send|check|drive|import-linkedin|import-github|profile|export|claim|correct|pref|first-run>".into()),
    };
    st.close()?;
    Ok(out)
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match run(&args) {
        Ok(o) => print!("{o}"),
        Err(e) => {
            eprintln!("{e}");
            std::process::exit(1);
        }
    }
}
