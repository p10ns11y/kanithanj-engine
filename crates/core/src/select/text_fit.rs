//! Deterministic posting-text fit: description skill overlap against the public
//! profile and claims, else the title-family share of profile nodes.
//! `prepare` uses this when no ranked score exists. The algorithm matches `Scorer::role_fit`.
use regex::Regex;
use serde_json::{json, Value};
use std::collections::BTreeSet;

/// Label written on generated scores and in PACK.md.
pub const KIND: &str = "text_fit";

/// Same family order as the select scorer (first match wins).
pub const FAMILY_ORDER: [&str; 5] = ["fullstack", "frontend", "product", "agentic", "general"];

const DEFAULT_WEIGHTS: &str = include_str!("text_fit_weights.json");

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

/// A computed text fit, or an explicit unknown with a reason (never a guess).
#[derive(Debug, Clone, PartialEq)]
pub struct TextFit {
    /// 0-100, rounded from role_fit. None = unknown.
    pub score: Option<f64>,
    pub role_fit: Option<f64>,
    pub kind: String,
    pub family: Option<String>,
    pub basis: String,
    pub skills: Value,
    pub unknown_reason: Option<String>,
}

/// Score one posting from its title/description plus optional public profile JSONL and claims markdown.
pub fn compute(
    title: &str,
    description: Option<&str>,
    profile_jsonl: Option<&str>,
    claims: Option<&str>,
    weights: &Value,
) -> Result<TextFit, String> {
    let (skills, ids) = lexicon(profile_jsonl, claims, weights)?;
    if ids.is_empty() && !skills.iter().any(|(_, _, mine)| *mine) {
        return Ok(TextFit {
            score: None,
            role_fit: None,
            kind: KIND.into(),
            family: None,
            basis: String::new(),
            skills: json!({"required": {"has": [], "lacks": []}, "nice": {"has": [], "lacks": []}}),
            unknown_reason: Some("no profile or claims to score against".into()),
        });
    }
    let families = families_from_weights(weights)?;
    let family = match_family(title, &families);
    let fam_sk = family_skills(weights, family.as_deref());
    let (v, basis, sk) = role_fit_from_parts(title, description, family.as_deref(), &skills, &ids, &fam_sk);
    Ok(match v {
        Some(v) => TextFit {
            score: Some((v * 100.0).round()),
            role_fit: Some(v),
            kind: KIND.into(),
            family,
            basis,
            skills: sk,
            unknown_reason: None,
        },
        None => TextFit {
            score: None,
            role_fit: None,
            kind: KIND.into(),
            family,
            basis,
            skills: sk,
            unknown_reason: Some("posting text names no scoreable skills and no title family".into()),
        },
    })
}

pub fn scores_file_entry(posting_id: &str, fit: &TextFit) -> Value {
    json!({
        "note": "Generated by prepare from posting text plus the public profile and claims.",
        "scores": {
            posting_id: {
                "score": fit.score,
                "kind": fit.kind,
                "basis": fit.basis,
            }
        }
    })
}
