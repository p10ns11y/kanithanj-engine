//! General expert layer (det): mutual fit and odds of an offer, separate from his preference layer in score.rs.
//! Facts come from a per-posting file (box path for real data; synthetic fixture in the repo). Nothing is guessed:
//! a sub-input with no value is "unknown"; a factor with every sub-input unknown is excluded and the remaining
//! weights are renormalized. A hard red flag vetoes the posting (general and combined = 0, vetoed = true).
use serde_json::{json, Value};

/// (factor, default weight, sub-inputs). Sub-input values are 0..1; the factor value is their mean over known ones.
pub const GENERAL: [(&str, f64, &[&str]); 8] = [
    ("skill_match", 0.20, &["must_have_overlap"]),
    (
        "hire_likelihood",
        0.15,
        &["seniority_fit", "fresh_under_14d", "referral_or_warm_intro", "unlike_past_rejections"],
    ),
    (
        "niche_fit",
        0.15,
        &["adjacent_thinking", "product_creativity", "early_bottleneck_catching", "human_approved_agent_tooling"],
    ),
    ("comp_stability", 0.15, &["pay_vs_debt_plan", "funding_runway", "contract_security"]),
    ("location_visa", 0.10, &["stockholm_or_eu_remote", "sponsored_relocation", "timezone_family"]),
    ("growth", 0.10, &["team_quality", "mentoring_manager", "frontier_problems"]),
    ("process_cost", 0.10, &["rounds", "take_home_size", "time_to_offer"]),
    ("culture", 0.05, &["culture_signals", "layoff_history", "posting_honesty"]),
];

/// The one general sub-input that measures hiring speed; the preference `flow` factor owns speed when it is known.
pub const SPEED_SIGNAL: &str = "time_to_offer";

/// Signals the preference fast-hiring factor reads (companies.csv column). Disjoint from every GENERAL sub-input.
pub const PREFERENCE_FLOW_SIGNALS: [&str; 1] = ["companies.csv:flow_est_0_5"];

/// Default blend: final = 0.5 * preference + 0.5 * general.
pub const BLEND: (f64, f64) = (0.5, 0.5);

fn weight(cfg: &Value, name: &str, default: f64) -> f64 {
    cfg["weights"][name].as_f64().unwrap_or(default)
}

/// Score one posting's general facts. `age_days` (from the posting) fills fresh_under_14d when facts exist but leave it out;
/// with no facts at all the whole layer is unknown.
/// `pref_flow_known`: the preference layer's `flow` factor already counts how fast and clear the hiring is, so the
/// speed sub-input `time_to_offer` is deferred to it (marked deferred, not counted). process_cost then reads only
/// effort signals (rounds, take-home size) from the general facts file, never the companies.csv flow column.
pub fn score_general(cfg: &Value, facts: Option<&Value>, age_days: Option<i64>, pref_flow_known: bool) -> Value {
    let mut factors = vec![];
    let (mut num, mut den, mut total) = (0.0, 0.0, 0.0);
    let mut used = vec![];
    let mut unknown = vec![];
    for (name, dw, subs) in GENERAL {
        let w = weight(cfg, name, dw);
        total += w;
        let mut inputs = vec![];
        let mut known = vec![];
        for s in subs {
            let f = facts.map_or(&Value::Null, |x| &x[name][*s]);
            let mut v = f["value"].as_f64().filter(|x| (0.0..=1.0).contains(x));
            let mut basis = f["basis"].as_str().unwrap_or("").to_string();
            if *s == "fresh_under_14d" && v.is_none() && facts.is_some() {
                if let Some(a) = age_days {
                    v = Some(if a < 14 { 1.0 } else { 0.0 });
                    basis = format!("posting age {a} days");
                }
            }
            let sub_deferred = *s == SPEED_SIGNAL && pref_flow_known;
            if sub_deferred {
                v = None;
                basis = "counted by the preference flow factor".into();
            }
            if let Some(x) = v {
                known.push(x);
            }
            let status = match (sub_deferred, v.is_some()) {
                (true, _) => "deferred_to_preference_flow",
                (false, true) => "known",
                (false, false) => "unknown",
            };
            inputs.push(json!({"name": s, "value": v, "status": status, "basis": basis}));
        }
        let value = if known.is_empty() { None } else { Some(known.iter().sum::<f64>() / known.len() as f64) };
        let status = if value.is_some() { "known" } else { "unknown" };
        if let Some(v) = value {
            num += w * v;
            den += w;
            used.push(name);
        } else {
            unknown.push(name);
        }
        factors.push(json!({"name": name, "weight": w, "value": value, "status": status, "counted": value.is_some(), "inputs": inputs}));
    }
    let flags: Vec<Value> = facts.and_then(|f| f["red_flags"].as_array()).cloned().unwrap_or_default();
    let vetoed = flags.iter().any(|f| f["hard"] == true);
    let raw = if den > 0.0 { Some(num / den) } else { None };
    let score = if vetoed { Some(0.0) } else { raw };
    let coverage = if total > 0.0 { den / total } else { 0.0 };
    json!({"score": score, "raw_score": raw, "known_weight": den, "total_weight": total, "coverage": coverage, "factors_used": used, "vetoed": vetoed, "red_flags": flags, "unknown_factors": unknown, "factors": factors})
}

/// Coverage of the combined score: blend-weighted coverage of each layer (a missing layer counts as 0).
pub fn combined_coverage(cfg: &Value, pref_coverage: f64, general: &Value) -> f64 {
    let bp = cfg["blend"]["preference"].as_f64().unwrap_or(BLEND.0);
    let bg = cfg["blend"]["general"].as_f64().unwrap_or(BLEND.1);
    let gc = general["coverage"].as_f64().unwrap_or(0.0);
    if bp + bg <= 0.0 {
        return 0.0;
    }
    (bp * pref_coverage + bg * gc) / (bp + bg)
}

/// Combined = (bp * preference + bg * general) / (bp + bg) over the known layers; a hard red flag gives 0.
pub fn combine(cfg: &Value, preference: Option<f64>, general: &Value) -> Option<f64> {
    if general["vetoed"] == true {
        return Some(0.0);
    }
    let bp = cfg["blend"]["preference"].as_f64().unwrap_or(BLEND.0);
    let bg = cfg["blend"]["general"].as_f64().unwrap_or(BLEND.1);
    let parts: Vec<(f64, f64)> = [(bp, preference), (bg, general["score"].as_f64())]
        .into_iter()
        .filter_map(|(w, v)| v.map(|v| (w, v)))
        .collect();
    let den: f64 = parts.iter().map(|p| p.0).sum();
    if parts.is_empty() || den <= 0.0 {
        return None;
    }
    Some(parts.iter().map(|p| p.0 * p.1).sum::<f64>() / den)
}
