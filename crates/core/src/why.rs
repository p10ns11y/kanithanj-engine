//! Why lane (det): evidence-backed reasons for a picked posting, built only from facts the tool already holds
//! (the posting row, the hard-rule profile, the det rank row and/or select trace). Never invents a claim:
//! a missing fact is reported with `known: false` and value "Unknown".
use crate::rules::Profile;
use crate::sweep::Posting;
use crate::time::parse_ts;
use serde_json::{json, Value};

fn reason(claim: &str, basis: &str, value: Value, known: bool) -> Value {
    json!({"claim": claim, "basis": basis, "value": if known { value } else { json!("Unknown") }, "known": known})
}

/// `rank` = the det:rank@1 row for this posting (from ranked.json), `trace` = its det:select@1 trace, if any.
pub fn why_reasons(
    p: &Posting,
    prof: &Profile,
    clock: &str,
    rank: Option<(usize, usize, &Value)>,
    trace: Option<&Value>,
) -> Result<Vec<Value>, String> {
    let now = parse_ts(clock)?;
    let src = format!("posting {} ({})", p.source, p.url);
    let mut out = vec![];
    match p.published_at.as_deref() {
        Some(d) => {
            let age = (now - parse_ts(d)?).num_days();
            let how = p.published_at_source.as_deref().unwrap_or("read");
            out.push(reason(
                &format!("fresh: published {age}d ago, within the {}d limit", prof.max_age_days),
                &format!("{src}: published_at ({how})"),
                json!(age),
                true,
            ));
        }
        None => out.push(reason("published date", &format!("{src}: published_at"), Value::Null, false)),
    }
    out.push(reason("open at last read", &format!("{src}: open"), json!(p.open), true));
    let wp = p.work_permit.as_deref().unwrap_or("unknown");
    out.push(reason("work permit for the location", &format!("{src}: work_permit"), json!(wp), wp != "unknown"));
    match p.location.as_deref() {
        Some(l) => out.push(reason("location", &format!("{src}: location"), json!(l), true)),
        None => out.push(reason("location", &format!("{src}: location"), Value::Null, false)),
    }
    match p.remote {
        Some(r) => out.push(reason("remote", &format!("{src}: remote"), json!(r), true)),
        None => out.push(reason("remote", &format!("{src}: remote"), Value::Null, false)),
    }
    out.push(reason(
        "passed hard rules (eligible, open, fresh, no recent same-firm reject, no active apply)",
        "det:rules@1",
        json!(true),
        true,
    ));
    if let Some((i, n, r)) = rank {
        let kind = r["score_kind"].as_str().unwrap_or("unknown");
        out.push(reason(&format!("ranked {} of {n}", i + 1), "det:rank@1 ranked.json", json!(i + 1), true));
        let s = r["score"].as_f64();
        out.push(reason(&format!("fit score ({kind})"), "scores file via det:rank@1", json!(s), s.is_some()));
    }
    if let Some(t) = trace {
        let s = t["score"].as_f64();
        out.push(reason("select score", "det:select@1 traces.json", json!(s), s.is_some()));
        for f in t["factors"].as_array().into_iter().flatten() {
            let name = f["name"].as_str().unwrap_or("?");
            let v = &f["value"];
            let label = if f["estimate"] == true { "estimate" } else { "sourced" };
            out.push(reason(&format!("factor {name} ({label})"), "det:select@1 traces.json", v.clone(), !v.is_null()));
        }
    }
    if rank.is_none() && trace.is_none() {
        out.push(reason("fit score", "no scores file or select trace for this run", Value::Null, false));
    }
    Ok(out)
}
