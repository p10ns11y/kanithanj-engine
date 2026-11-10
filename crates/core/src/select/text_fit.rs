//! Deterministic posting-text fit with an explainable, capped breakdown.
//! Skills (core vs peripheral, required vs nice-to-have), seniority, domain,
//! and explicit penalties for lacked requirements. `prepare` uses this when no
//! ranked score exists. `role_fit_from_parts` stays the select scorer's algorithm.
use regex::Regex;
use serde_json::{json, Value};
use std::collections::BTreeSet;

/// Label written on generated scores and in PACK.md.
pub const KIND: &str = "text_fit";

/// Same family order as the select scorer (first match wins).
pub const FAMILY_ORDER: [&str; 5] = ["fullstack", "frontend", "product", "agentic", "general"];

const DEFAULT_WEIGHTS: &str = include_str!("text_fit_weights.json");
const TITLE_FAMILY_SKILL_SCALE: f64 = 0.7;
const TITLE_ONLY_TOTAL_CAP: f64 = 50.0;
const SENIORITY_GAP: f64 = 3.0;

/// Bundled title families, family skills and skill vocab (same as the select fixture).
pub fn default_weights() -> Value {
    serde_json::from_str(DEFAULT_WEIGHTS).expect("bundled text_fit_weights.json")
}

pub fn families_from_weights(weights: &Value) -> Result<Vec<(String, Regex)>, String> {
    let fam = weights["title_families"].as_object().ok_or("weights: title_families missing")?;
    let mut out = vec![];
    for name in FAMILY_ORDER {
        let pat = fam.get(name).and_then(Value::as_str).ok_or(format!("weights: family {name} missing"))?;
        out.push((name.into(), Regex::new(&format!("(?i){pat}")).map_err(|e| e.to_string())?));
    }
    Ok(out)
}

pub fn family_skills(weights: &Value, family: Option<&str>) -> Vec<String> {
    family
        .and_then(|f| weights["family_skills"][f].as_array())
        .map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect())
        .unwrap_or_default()
}

pub fn match_family(title: &str, families: &[(String, Regex)]) -> Option<String> {
    families.iter().find(|(_, r)| r.is_match(title)).map(|(n, _)| n.clone())
}

/// `needle` occurs in `hay` with no letter, digit, `+` or `#` touching either side.
pub fn has_word(hay: &str, needle: &str) -> bool {
    if needle.is_empty() {
        return false;
    }
    let edge = |c: Option<char>| c.is_none_or(|c| !(c.is_alphanumeric() || c == '+' || c == '#'));
    hay.match_indices(needle).any(|(i, _)| {
        let before = hay[..i].chars().next_back();
        let after = hay[i + needle.len()..].chars().next();
        edge(before) && edge(after)
    })
}

/// (id, lowercase aliases, possessed).
pub type Skill = (String, Vec<String>, bool);

/// Same return as `Scorer::role_fit`: (value 0-1, basis, required/nice skill lists).
pub fn role_fit_from_parts(
    title: &str,
    description: Option<&str>,
    family: Option<&str>,
    skills: &[Skill],
    profile_ids: &BTreeSet<String>,
    family_skills: &[String],
) -> (Option<f64>, String, Value) {
    let empty = json!({"required": {"has": [], "lacks": []}, "nice": {"has": [], "lacks": []}});
    if let Some(d) = description {
        let text = format!(" {title} {d} ").to_lowercase();
        let marker = Regex::new(
            r"nice[- ]to[- ]have|bonus points|\bbonus\b|preferred qualifications|would be a plus|is a plus|\bplus if\b",
        )
        .expect("static regex");
        let cut = marker.find(&text).map_or(text.len(), |m| m.start());
        let (req, nice) = (format!("{} ", &text[..cut]), format!(" {}", &text[cut..]));
        let split = |part: &str, other: Option<&str>| {
            let (mut has, mut lacks) = (vec![], vec![]);
            for (id, aliases, mine) in skills {
                let hit = |t: &str| aliases.iter().any(|a| has_word(t, a));
                if hit(part) && !other.is_some_and(hit) {
                    if *mine {
                        has.push(id.clone());
                    } else {
                        lacks.push(id.clone());
                    }
                }
            }
            (has, lacks)
        };
        let (rh, rl) = split(&req, None);
        let (nh, nl) = split(&nice, Some(&req));
        if !(rh.is_empty() && rl.is_empty()) {
            let v = rh.len() as f64 / (rh.len() + rl.len()) as f64;
            let basis = format!(
                "description: required has {rh:?}, lacks {rl:?}; nice has {nh:?}, lacks {nl:?} (public graph + skill_vocab)"
            );
            let sk = json!({"required": {"has": rh, "lacks": rl}, "nice": {"has": nh, "lacks": nl}});
            return (Some(v), basis, sk);
        }
    }
    let v = (!family_skills.is_empty())
        .then(|| family_skills.iter().filter(|s| profile_ids.contains(*s)).count() as f64 / family_skills.len() as f64);
    (v, format!("title family {family:?} -> profile nodes {family_skills:?} (public graph)"), empty)
}

/// Public profile JSONL plus skill_vocab, with claims flipping matching vocab (and profile) nodes to possessed.
pub fn lexicon(
    profile_jsonl: Option<&str>,
    claims: Option<&str>,
    weights: &Value,
) -> Result<(Vec<Skill>, BTreeSet<String>), String> {
    let mut skills: Vec<Skill> = vec![];
    let mut ids = BTreeSet::new();
    if let Some(profile) = profile_jsonl {
        for l in profile.lines().filter(|l| !l.trim().is_empty()) {
            let v: Value = serde_json::from_str(l).map_err(|e| format!("profile: {e}"))?;
            if v["visibility"] != "public" {
                return Err(format!("profile: non-public node {} must not be loaded", v["id"]));
            }
            let id = v["id"].as_str().unwrap_or_default().to_string();
            if v["type"] == "Skill" {
                let mut al: Vec<String> = v["aliases"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(|a| a.as_str().map(str::to_lowercase))
                    .collect();
                al.push(v["label"].as_str().unwrap_or_default().to_lowercase());
                al.sort();
                al.dedup();
                skills.push((id.clone(), al, true));
            }
            ids.insert(id);
        }
    }
    for (id, al) in weights["skill_vocab"].as_object().into_iter().flatten() {
        let al: Vec<String> =
            al.as_array().into_iter().flatten().filter_map(|a| a.as_str().map(str::to_lowercase)).collect();
        skills.push((id.clone(), al, false));
    }
    if let Some(claims) = claims {
        let hay = format!(" {} ", claims.to_lowercase());
        for (id, aliases, mine) in skills.iter_mut() {
            if aliases.iter().any(|a| has_word(&hay, a)) {
                *mine = true;
                ids.insert(id.clone());
            }
        }
    }
    Ok((skills, ids))
}

/// Optional posting context and profile facts used by the breakdown (never guessed when absent).
#[derive(Debug, Clone, Default)]
pub struct FitContext {
    pub location: Option<String>,
    pub remote: Option<bool>,
    pub firm: Option<String>,
    pub facts: ProfileFacts,
}

/// Structured facts the public graph does not have to carry (years, languages, domains, degrees).
#[derive(Debug, Clone, Default)]
pub struct ProfileFacts {
    pub seniority: Option<String>,
    pub years: Option<f64>,
    pub domains: BTreeSet<String>,
    pub languages: BTreeSet<String>,
    pub location: Option<String>,
    pub country: Option<String>,
    pub onsite_ok: Vec<String>,
    pub clearance: Option<bool>,
    pub degrees: BTreeSet<String>,
}

impl ProfileFacts {
    pub fn from_value(v: &Value) -> Self {
        let strs = |k: &str| -> BTreeSet<String> {
            v[k].as_array().into_iter().flatten().filter_map(|x| x.as_str().map(|s| s.to_lowercase())).collect()
        };
        let onsite_ok: Vec<String> = v["onsite_ok"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|x| x.as_str().map(|s| s.to_lowercase()))
            .collect();
        ProfileFacts {
            seniority: v["seniority"].as_str().map(|s| s.to_lowercase()),
            years: v["years"].as_f64().or_else(|| v["years"].as_i64().map(|n| n as f64)),
            domains: strs("domains"),
            languages: strs("languages"),
            location: v["location"].as_str().map(|s| s.to_string()),
            country: v["country"].as_str().map(|s| s.to_uppercase()),
            onsite_ok,
            clearance: v["clearance"].as_bool(),
            degrees: strs("degrees"),
        }
    }

    /// Domain / Language / Seniority nodes in the public JSONL (visibility already checked by lexicon).
    pub fn merge_public_nodes(&mut self, profile_jsonl: &str) {
        for l in profile_jsonl.lines().filter(|l| !l.trim().is_empty()) {
            let Ok(v) = serde_json::from_str::<Value>(l) else { continue };
            if v["visibility"] != "public" {
                continue;
            }
            let label = v["label"].as_str().unwrap_or("").to_lowercase();
            match v["type"].as_str().unwrap_or("") {
                "Domain" => {
                    if !label.is_empty() {
                        self.domains.insert(label);
                    }
                }
                "Language" => {
                    if !label.is_empty() {
                        self.languages.insert(label);
                    }
                }
                "Seniority" => {
                    if self.seniority.is_none() && !label.is_empty() {
                        self.seniority = Some(label);
                    }
                    if self.years.is_none() {
                        self.years = v["years"].as_f64().or_else(|| v["years"].as_i64().map(|n| n as f64));
                    }
                }
                "Location" if self.location.is_none() && !label.is_empty() => {
                    self.location = Some(v["label"].as_str().unwrap_or("").to_string());
                }
                _ => {}
            }
        }
    }
}

/// A computed text fit, or an explicit unknown with a reason (never a guess).
#[derive(Debug, Clone, PartialEq)]
pub struct TextFit {
    /// 0-100, rounded from the capped breakdown. None = unknown.
    pub score: Option<f64>,
    pub role_fit: Option<f64>,
    pub kind: String,
    pub family: Option<String>,
    pub basis: String,
    pub skills: Value,
    pub unknown_reason: Option<String>,
    pub components: Value,
}

/// Score one posting from its title/description plus optional public profile JSONL and claims markdown.
pub fn compute(
    title: &str,
    description: Option<&str>,
    profile_jsonl: Option<&str>,
    claims: Option<&str>,
    weights: &Value,
) -> Result<TextFit, String> {
    compute_with(title, description, profile_jsonl, claims, weights, &FitContext::default())
}

/// Same as `compute`, with posting location/firm and profile facts for seniority, domain and penalties.
pub fn compute_with(
    title: &str,
    description: Option<&str>,
    profile_jsonl: Option<&str>,
    claims: Option<&str>,
    weights: &Value,
    ctx: &FitContext,
) -> Result<TextFit, String> {
    let (skills, ids) = lexicon(profile_jsonl, claims, weights)?;
    if ids.is_empty() && !skills.iter().any(|(_, _, mine)| *mine) {
        return Ok(unknown_fit("no profile or claims to score against"));
    }
    let families = families_from_weights(weights)?;
    let family = match_family(title, &families);
    let fam_sk = family_skills(weights, family.as_deref());
    let (v, basis, sk) = role_fit_from_parts(title, description, family.as_deref(), &skills, &ids, &fam_sk);
    let role_fit = match v {
        Some(v) => v,
        None => {
            let mut facts_probe = ctx.facts.clone();
            if let Some(profile) = profile_jsonl {
                facts_probe.merge_public_nodes(profile);
            }
            if !has_requirement_signal(title, description.unwrap_or(""), ctx, &facts_probe) {
                let mut fit = unknown_fit("posting text names no scoreable skills and no title family");
                fit.family = family;
                fit.basis = basis;
                fit.skills = sk;
                return Ok(fit);
            }
            0.0
        }
    };

    let mut facts = ctx.facts.clone();
    if let Some(profile) = profile_jsonl {
        facts.merge_public_nodes(profile);
    }
    infer_domains_from_skills(&mut facts, &ids);

    let skills_max = f64_key(weights, &["component_max", "skills"], 50.0);
    let sen_max = f64_key(weights, &["component_max", "seniority"], 25.0);
    let dom_max = f64_key(weights, &["component_max", "domain"], 25.0);
    let family_scale = weights["title_family_skill_scale"].as_f64().unwrap_or(TITLE_FAMILY_SKILL_SCALE);

    let desc_split = skill_lists(&sk);
    let used_description = !desc_split.0.is_empty() || !desc_split.1.is_empty();
    let has_description = description.is_some_and(|d| !d.trim().is_empty());
    let title_only = !has_description;
    let (skills_pts, skills_note) = if used_description {
        weighted_skills(&desc_split.0, &desc_split.1, &desc_split.2, &desc_split.3, skills_max, weights)
    } else if family.is_some() && !fam_sk.is_empty() {
        ((skills_max * role_fit * family_scale).round(), format!("title family share {role_fit} scaled {family_scale}"))
    } else {
        (0.0, "posting names no scoreable skills".into())
    };

    let (sen_pts, sen_note, sen_known, sen_delta) = seniority_points(title, description.unwrap_or(""), &facts, sen_max);
    let (dom_pts, dom_note, dom_known) =
        domain_points(title, description.unwrap_or(""), ctx, &facts, family.as_deref(), dom_max);

    let mut penalties: Vec<(String, f64)> = vec![];
    if used_description {
        skill_penalties(&desc_split.1, weights, &mut penalties);
    }
    requirement_penalties(title, description.unwrap_or(""), ctx, &facts, sen_delta, weights, &mut penalties);
    let penalty_total: f64 = penalties.iter().map(|(_, n)| *n).sum();

    let raw = skills_pts + sen_pts.unwrap_or(0.0) + dom_pts.unwrap_or(0.0) - penalty_total;
    let mut score = raw.clamp(0.0, 100.0).round();
    let title_only_cap = weights["title_only_total_cap"].as_f64().unwrap_or(TITLE_ONLY_TOTAL_CAP);
    let title_only_capped = title_only && score > title_only_cap;
    if title_only_capped {
        score = title_only_cap;
    }

    let mut basis = basis;
    basis.push_str(&format!(
        "; breakdown skills {skills_pts}/{skills_max}, seniority {}, domain {}, penalties -{penalty_total}",
        sen_pts.map(|n| n.to_string()).unwrap_or_else(|| "omitted".into()),
        dom_pts.map(|n| n.to_string()).unwrap_or_else(|| "omitted".into()),
    ));
    if !used_description {
        basis.push_str(&format!("; low-confidence: title only (no posting description), cap {title_only_cap}"));
    }

    let components = json!({
        "skills": {"score": skills_pts, "max": skills_max, "note": skills_note},
        "seniority": component_json(sen_pts, sen_max, &sen_note, sen_known),
        "domain": component_json(dom_pts, dom_max, &dom_note, dom_known),
        "penalties": penalties.iter().map(|(why, n)| json!({"reason": why, "amount": n})).collect::<Vec<_>>(),
        "penalty_total": penalty_total,
        "confidence": if title_only { "low" } else { "normal" },
        "confidence_reason": if title_only {
            json!("title only; family skills inferred, no posting description")
        } else {
            Value::Null
        },
        "title_only_cap": if title_only { json!(title_only_cap) } else { Value::Null },
        "title_only_capped": title_only_capped,
    });

    Ok(TextFit {
        score: Some(score),
        role_fit: Some(role_fit),
        kind: KIND.into(),
        family,
        basis,
        skills: sk,
        unknown_reason: None,
        components,
    })
}

fn unknown_fit(why: &str) -> TextFit {
    TextFit {
        score: None,
        role_fit: None,
        kind: KIND.into(),
        family: None,
        basis: String::new(),
        skills: json!({"required": {"has": [], "lacks": []}, "nice": {"has": [], "lacks": []}}),
        unknown_reason: Some(why.into()),
        components: Value::Null,
    }
}

fn f64_key(weights: &Value, path: &[&str], default: f64) -> f64 {
    let mut v = weights;
    for k in path {
        v = &v[k];
    }
    v.as_f64().unwrap_or(default)
}

fn skill_lists(sk: &Value) -> (Vec<String>, Vec<String>, Vec<String>, Vec<String>) {
    let arr = |side: &str, key: &str| {
        sk[side][key].as_array().into_iter().flatten().filter_map(|x| x.as_str().map(String::from)).collect()
    };
    (arr("required", "has"), arr("required", "lacks"), arr("nice", "has"), arr("nice", "lacks"))
}

fn is_core(id: &str, weights: &Value) -> bool {
    if let Some(list) = weights["core_skills"].as_array() {
        if list.iter().any(|x| x.as_str() == Some(id)) {
            return true;
        }
    }
    id.starts_with("skill:") || id.starts_with("niche:")
}

fn weighted_skills(
    req_has: &[String],
    req_lacks: &[String],
    nice_has: &[String],
    nice_lacks: &[String],
    max: f64,
    weights: &Value,
) -> (f64, String) {
    let w_req_c = f64_key(weights, &["skill_weights", "required_core"], 3.0);
    let w_req_p = f64_key(weights, &["skill_weights", "required_peripheral"], 1.0);
    let w_nice_c = f64_key(weights, &["skill_weights", "nice_core"], 1.0);
    let w_nice_p = f64_key(weights, &["skill_weights", "nice_peripheral"], 0.5);
    let mut has_w = 0.0;
    let mut all_w = 0.0;
    let mut add = |ids: &[String], core_w: f64, peri_w: f64, possessed: bool| {
        for id in ids {
            let w = if is_core(id, weights) { core_w } else { peri_w };
            all_w += w;
            if possessed {
                has_w += w;
            }
        }
    };
    add(req_has, w_req_c, w_req_p, true);
    add(req_lacks, w_req_c, w_req_p, false);
    add(nice_has, w_nice_c, w_nice_p, true);
    add(nice_lacks, w_nice_c, w_nice_p, false);
    let ratio = if all_w > 0.0 { has_w / all_w } else { 0.0 };
    let pts = (max * ratio).round();
    let note = format!(
        "required has {}, lacks {}; nice has {}, lacks {} (core vs peripheral weighted)",
        req_has.join(", "),
        req_lacks.join(", "),
        nice_has.join(", "),
        nice_lacks.join(", ")
    );
    (pts, note)
}

fn skill_penalties(req_lacks: &[String], weights: &Value, out: &mut Vec<(String, f64)>) {
    let core_p = f64_key(weights, &["penalties", "required_core"], 8.0);
    let peri_p = f64_key(weights, &["penalties", "required_peripheral"], 4.0);
    for id in req_lacks {
        let (n, kind) = if is_core(id, weights) { (core_p, "core") } else { (peri_p, "peripheral") };
        out.push((format!("lacked required {kind} {id}"), n));
    }
}

fn seniority_level(label: &str) -> Option<f64> {
    match label {
        "intern" => Some(0.0),
        "junior" => Some(1.0),
        "mid" => Some(2.0),
        "unspecified" => Some(2.5),
        "senior" => Some(3.0),
        "staff" => Some(4.0),
        "principal" => Some(5.0),
        "director" => Some(6.0),
        _ => None,
    }
}

fn years_to_seniority(years: f64) -> &'static str {
    if years < 2.0 {
        "junior"
    } else if years < 5.0 {
        "mid"
    } else if years < 10.0 {
        "senior"
    } else if years < 15.0 {
        "staff"
    } else {
        "principal"
    }
}

fn title_seniority(title: &str) -> Option<&'static str> {
    let t = title.to_lowercase();
    let hit = |pats: &[&str]| pats.iter().any(|p| t.contains(p));
    if hit(&["intern", "internship", "apprentice"]) {
        Some("intern")
    } else if hit(&["junior", "jr.", "jr ", "entry-level", "entry level", "early career", "graduate"]) {
        Some("junior")
    } else if hit(&["staff "]) || t.contains("staff engineer") || t.starts_with("staff") {
        Some("staff")
    } else if hit(&["principal", "distinguished"]) {
        Some("principal")
    } else if hit(&["director", "vice president", "vp of", "head of engineering", " cto", "cto "]) || t == "cto" {
        Some("director")
    } else if hit(&["senior", "sr.", "sr "]) || t.starts_with("sr ") {
        Some("senior")
    } else if hit(&["mid-level", "mid level", "midlevel"]) {
        Some("mid")
    } else if hit(&["engineer", "developer", "programmer"]) {
        Some("unspecified")
    } else {
        None
    }
}

fn min_years_required(text: &str) -> Option<f64> {
    let re = Regex::new(r"(?i)(?:at least|minimum(?: of)?)\s+(\d+)\s*\+?\s*years|(\d+)\s*\+\s*years|(\d+)\s+years\s+of\s+(?:experience|professional|relevant)").expect("years regex");
    let mut best: Option<f64> = None;
    for cap in re.captures_iter(text) {
        let n = cap.get(1).or(cap.get(2)).or(cap.get(3)).and_then(|m| m.as_str().parse::<f64>().ok());
        if let Some(n) = n {
            // bare "N years of experience" can appear in many places; keep the maximum stated floor
            best = Some(best.map_or(n, |b| b.max(n)));
        }
    }
    best
}

fn seniority_points(
    title: &str,
    description: &str,
    facts: &ProfileFacts,
    max: f64,
) -> (Option<f64>, String, bool, Option<f64>) {
    let profile_label = facts.seniority.clone().or_else(|| facts.years.map(years_to_seniority).map(str::to_string));
    let Some(profile_label) = profile_label else {
        return (None, "omitted: no profile seniority or years".into(), false, None);
    };
    let Some(p_lvl) = seniority_level(&profile_label) else {
        return (None, format!("omitted: unknown profile seniority {profile_label}"), false, None);
    };
    let Some(t_label) = title_seniority(title) else {
        return (None, "omitted: title has no engineering seniority signal".into(), false, None);
    };
    let t_lvl = seniority_level(t_label).unwrap_or(2.5);
    let delta = (p_lvl - t_lvl).abs();
    let pts = (max * (1.0 - (delta / SENIORITY_GAP).min(1.0))).round();
    let years = facts.years.map(|y| format!(", {y} years")).unwrap_or_default();
    let req_years = min_years_required(&format!("{title}\n{description}"));
    let note = format!("title {t_label} vs profile {profile_label}{years}; required years {req_years:?}");
    (Some(pts), note, true, Some(delta))
}

fn domain_rules() -> Vec<(&'static str, Vec<&'static str>, f64)> {
    vec![
        ("product", vec!["product engineer", "product engineering"], 2.0),
        ("fullstack", vec!["full-stack", "fullstack", "full stack"], 2.0),
        ("frontend", vec!["front-end", "frontend", "front end"], 2.0),
        ("agentic", vec!["forward deployed", "ai engineer", "agentic"], 2.0),
        ("devtools", vec!["developer tools", "devtools", " developer platform"], 2.0),
        (
            "health",
            vec![
                "healthcare",
                "health care",
                "digital health",
                "health-tech",
                "healthtech",
                "clinical",
                "medical device",
                "patient data",
            ],
            1.0,
        ),
        ("fintech", vec!["fintech", "payments", "banking"], 1.0),
        ("embedded", vec!["embedded", "firmware", "microcontroller", "rtos"], 3.0),
        ("data-science", vec!["data scientist", "data science", "machine learning engineer", "ml engineer"], 3.0),
    ]
}

fn posting_domains(title: &str, description: &str, ctx: &FitContext, family: Option<&str>) -> Vec<(String, f64)> {
    let hay = format!("{} {} {}", title, description, ctx.firm.as_deref().unwrap_or("")).to_lowercase();
    let mut out = vec![];
    for (name, pats, w) in domain_rules() {
        if pats.iter().any(|p| hay.contains(p)) {
            out.push((name.to_string(), w));
        }
    }
    if let Some(firm) = ctx.firm.as_deref() {
        let f = firm.to_lowercase();
        if f.contains("health") && !out.iter().any(|(n, _)| n == "health") {
            out.push(("health".into(), 1.0));
        }
        if (f.contains("bank") || f.contains("pay")) && !out.iter().any(|(n, _)| n == "fintech") {
            out.push(("fintech".into(), 1.0));
        }
    }
    if out.is_empty() {
        if let Some(fam) = family {
            out.push((fam.to_string(), 2.0));
        }
    }
    out
}

fn infer_domains_from_skills(facts: &mut ProfileFacts, ids: &BTreeSet<String>) {
    if !facts.domains.is_empty() {
        return;
    }
    if ids.contains("skill:typescript") && ids.contains("skill:react") {
        facts.domains.insert("product".into());
        facts.domains.insert("frontend".into());
        facts.domains.insert("fullstack".into());
    }
    if ids.contains("niche:agentic-hitl") || ids.contains("skill:mcp") {
        facts.domains.insert("agentic".into());
    }
}

fn domain_points(
    title: &str,
    description: &str,
    ctx: &FitContext,
    facts: &ProfileFacts,
    family: Option<&str>,
    max: f64,
) -> (Option<f64>, String, bool) {
    let jd = posting_domains(title, description, ctx, family);
    if jd.is_empty() {
        return (None, "omitted: posting names no scoreable domain".into(), false);
    }
    if facts.domains.is_empty() {
        return (None, "omitted: no profile domains".into(), false);
    }
    let mut matched_w = 0.0;
    let mut total_w = 0.0;
    let mut matched = vec![];
    for (name, w) in &jd {
        total_w += *w;
        if facts.domains.contains(name) {
            matched_w += *w;
            matched.push(name.clone());
        }
    }
    let pts = if total_w > 0.0 { (max * matched_w / total_w).round() } else { 0.0 };
    let posting: Vec<&str> = jd.iter().map(|(n, _)| n.as_str()).collect();
    let note = format!("posting {}; matched {}", posting.join(", "), matched.join(", "));
    (Some(pts), note, true)
}

fn requirement_penalties(
    title: &str,
    description: &str,
    ctx: &FitContext,
    facts: &ProfileFacts,
    sen_delta: Option<f64>,
    weights: &Value,
    out: &mut Vec<(String, f64)>,
) {
    let hay = format!("{title}\n{description}").to_lowercase();
    let lang_p = f64_key(weights, &["penalties", "language"], 12.0);
    if swedish_required(&hay) && !facts.languages.is_empty() && !facts.languages.contains("swedish") {
        out.push(("swedish required".into(), lang_p));
    }
    let loc_p = f64_key(weights, &["penalties", "location"], 10.0);
    if onsite_mismatch(description, ctx, facts) {
        out.push(("on-site location does not match profile".into(), loc_p));
    }
    let clr_p = f64_key(weights, &["penalties", "clearance"], 15.0);
    if clearance_required(&hay) && facts.clearance == Some(false) {
        out.push(("clearance required".into(), clr_p));
    }
    let deg_p = f64_key(weights, &["penalties", "degree"], 8.0);
    if phd_required(&hay)
        && !facts.degrees.is_empty()
        && !facts.degrees.iter().any(|d| d.contains("phd") || d.contains("doctor"))
    {
        out.push(("phd required".into(), deg_p));
    }
    let years_p = f64_key(weights, &["penalties", "years"], 10.0);
    if let (Some(need), Some(have)) = (min_years_required(&hay), facts.years) {
        if have + 0.001 < need {
            out.push((format!("requires {need} years, profile has {have}"), years_p));
        }
    }
    let gap_p = f64_key(weights, &["penalties", "seniority_gap"], 15.0);
    if sen_delta.is_some_and(|d| d >= 2.0) {
        out.push(("seniority mismatch of two or more levels".into(), gap_p));
    }
}

fn has_requirement_signal(title: &str, description: &str, ctx: &FitContext, facts: &ProfileFacts) -> bool {
    let hay = format!("{title}\n{description}").to_lowercase();
    if swedish_required(&hay) && !facts.languages.is_empty() && !facts.languages.contains("swedish") {
        return true;
    }
    if clearance_required(&hay) && facts.clearance == Some(false) {
        return true;
    }
    if phd_required(&hay)
        && !facts.degrees.is_empty()
        && !facts.degrees.iter().any(|d| d.contains("phd") || d.contains("doctor"))
    {
        return true;
    }
    if onsite_mismatch(description, ctx, facts) {
        return true;
    }
    if let (Some(need), Some(have)) = (min_years_required(&hay), facts.years) {
        if have + 0.001 < need {
            return true;
        }
    }
    false
}

fn swedish_required(hay: &str) -> bool {
    if hay.contains("not required to speak swedish")
        || hay.contains("do not need to speak swedish")
        || hay.contains("swedish language skills are a plus")
        || hay.contains("swedish is a plus")
        || hay.contains("swedish skills are a plus")
    {
        return false;
    }
    let pats = [
        "fluent swedish",
        "swedish fluency",
        "fluency in swedish",
        "fluency in both swedish",
        "native level in swedish",
        "native-level fluency in swedish",
        "native-level in swedish",
        "swedish required",
        "required: swedish",
        "excellent swedish",
        "swedish language",
        "speak swedish",
        "native swedish",
        "mandatory swedish",
        "svenska",
    ];
    pats.iter().any(|p| hay.contains(p))
}

fn clearance_required(hay: &str) -> bool {
    hay.contains("security clearance") || hay.contains("nato secret") || hay.contains("must hold clearance")
}

fn phd_required(hay: &str) -> bool {
    hay.contains("phd required") || hay.contains("ph.d. required") || hay.contains("doctorate required")
}

fn onsite_mismatch(description: &str, ctx: &FitContext, facts: &ProfileFacts) -> bool {
    if ctx.remote == Some(true) {
        return false;
    }
    let text = format!("{} {}", description, ctx.location.as_deref().unwrap_or("")).to_lowercase();
    let onsite = ctx.remote == Some(false)
        || text.contains("on-site")
        || text.contains("onsite")
        || text.contains("on site")
        || text.contains("in-office")
        || text.contains("in office");
    if !onsite {
        return false;
    }
    let loc = ctx.location.as_deref().unwrap_or("").to_lowercase();
    if loc.is_empty() && facts.location.is_none() && facts.country.is_none() && facts.onsite_ok.is_empty() {
        return false;
    }
    if loc.is_empty() {
        return false;
    }
    let mut ok = facts.onsite_ok.clone();
    if let Some(l) = &facts.location {
        ok.push(l.to_lowercase());
    }
    if let Some(c) = &facts.country {
        ok.push(c.to_lowercase());
        if c == "SE" {
            ok.push("sweden".into());
            ok.push("stockholm".into());
        }
    }
    if ok.is_empty() {
        return false;
    }
    !ok.iter().any(|token| !token.is_empty() && loc.contains(token.as_str()))
}

fn component_json(score: Option<f64>, max: f64, note: &str, known: bool) -> Value {
    json!({"score": score, "max": max, "note": note, "known": known})
}

fn fmt_num(v: &Value) -> String {
    match v.as_f64() {
        Some(n) if n.fract() == 0.0 => format!("{}", n as i64),
        Some(n) => n.to_string(),
        None => v.to_string(),
    }
}

/// Markdown lines for PACK.md under the Known total (no heading).
pub fn components_markdown(fit: &TextFit) -> String {
    if fit.score.is_none() || fit.components.is_null() {
        return String::new();
    }
    let c = &fit.components;
    let line = |key: &str, label: &str| -> String {
        let n = &c[key];
        if n["known"] == false || n["score"].is_null() {
            format!("- {label}: omitted ({})\n", n["note"].as_str().unwrap_or("unknown"))
        } else {
            format!(
                "- {label}: {}/{} — {}\n",
                fmt_num(&n["score"]),
                fmt_num(&n["max"]),
                n["note"].as_str().unwrap_or("")
            )
        }
    };
    let mut s = line("skills", "Skills");
    // skills component always has a score when we have a total
    if c["skills"]["score"].is_number() && c["skills"].get("known").is_none() {
        s = format!(
            "- Skills: {}/{} — {}\n",
            fmt_num(&c["skills"]["score"]),
            fmt_num(&c["skills"]["max"]),
            c["skills"]["note"].as_str().unwrap_or("")
        );
    }
    s.push_str(&line("seniority", "Seniority"));
    s.push_str(&line("domain", "Domain"));
    let pens = c["penalties"].as_array();
    if pens.map(|a| a.is_empty()).unwrap_or(true) {
        s.push_str("- Penalties: none\n");
    } else {
        let bits: Vec<String> = pens
            .unwrap()
            .iter()
            .map(|p| format!("{} ({})", p["reason"].as_str().unwrap_or("?"), fmt_num(&p["amount"])))
            .collect();
        s.push_str(&format!("- Penalties: -{} — {}\n", fmt_num(&c["penalty_total"]), bits.join("; ")));
    }
    if c["confidence"] == "low" {
        s.push_str(&format!("- Confidence: low — {}\n", c["confidence_reason"].as_str().unwrap_or("title only")));
    }
    if c["title_only_capped"] == true {
        s.push_str(&format!("- Title-only cap: {} (no posting description)\n", fmt_num(&c["title_only_cap"])));
    }
    if let Some(total) = fit.score {
        s.push_str(&format!("- Total: {total} (skills + seniority + domain − penalties, clamped 0–100)\n"));
    }
    s
}

pub fn scores_file_entry(posting_id: &str, fit: &TextFit) -> Value {
    json!({
        "note": "Generated by prepare from posting text plus the public profile and claims.",
        "scores": {
            posting_id: {
                "score": fit.score,
                "kind": fit.kind,
                "basis": fit.basis,
                "components": fit.components,
            }
        }
    })
}
