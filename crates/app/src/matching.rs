//! Matching (session 4): each posting requirement against the verified profile, with an explanation per item.
//! Evidence weights: proven 1.0, implied 0.6, declared 0.4. `check` claims are shown but score 0.
//! A missing required skill lowers the score but never excludes the posting.
use crate::posting::{Class, Parsed};
use serde::Serialize;

/// Canonical skills with aliases (lowercase, matched on word boundaries). Short ambiguous names need context.
pub const VOCAB: &[(&str, &[&str])] = &[
    ("TypeScript", &["typescript", "ts"]),
    ("JavaScript", &["javascript", "js", "ecmascript"]),
    ("React", &["react", "react.js", "reactjs"]),
    ("Next.js", &["next.js", "nextjs"]),
    ("Node.js", &["node.js", "nodejs", "node"]),
    ("Vue", &["vue", "vue.js"]),
    ("Svelte", &["svelte", "sveltekit"]),
    ("Rust", &["rust"]),
    ("Go", &["golang", "go,", "go/", "(go)", "in go", "go and", "go or"]),
    ("Python", &["python"]),
    ("Java", &["java"]),
    ("Kotlin", &["kotlin"]),
    ("Swift", &["swift ", "swiftui"]),
    ("C++", &["c++"]),
    ("C#", &["c#", ".net"]),
    ("Ruby", &["ruby", "rails"]),
    ("Elixir", &["elixir"]),
    ("Scala", &["scala"]),
    ("GraphQL", &["graphql"]),
    ("PostgreSQL", &["postgres", "postgresql"]),
    ("SQL", &["sql"]),
    ("Kubernetes", &["kubernetes", "k8s"]),
    ("Docker", &["docker", "containers"]),
    ("AWS", &["aws", "amazon web services"]),
    ("GCP", &["gcp", "google cloud"]),
    ("Terraform", &["terraform"]),
    ("Kafka", &["kafka"]),
    ("Redis", &["redis"]),
    ("XState", &["xstate", "state machines", "statecharts"]),
    ("Accessibility", &["accessibility", "a11y", "wcag"]),
    ("Design systems", &["design system", "design systems"]),
    ("CSS", &["css", "tailwind"]),
    ("LLM", &["llm", "llms", "large language model"]),
    ("Agents", &["agentic", "agents", "ai agents", "agent"]),
    ("MCP", &["mcp", "model context protocol"]),
    ("Testing", &["testing", "test automation", "unit tests"]),
    ("CI/CD", &["ci/cd", "continuous integration", "continuous delivery"]),
    ("Distributed systems", &["distributed systems"]),
    ("Machine learning", &["machine learning", "ml"]),
    ("WebGL", &["webgl", "three.js", "webgpu"]),
];

/// (from, to, weight): knowing `from` implies `to` at a lower weight.
pub const IMPLIES: &[(&str, &str)] = &[
    ("Next.js", "React"),
    ("React", "JavaScript"),
    ("TypeScript", "JavaScript"),
    ("PostgreSQL", "SQL"),
    ("Kubernetes", "Docker"),
    ("Svelte", "JavaScript"),
    ("Vue", "JavaScript"),
];

pub fn tier_weight(t: &str) -> f64 {
    match t {
        "proven" => 1.0,
        "implied" => 0.6,
        "declared" => 0.4,
        _ => 0.0,
    }
}

/// Skills named in a text, by canonical name, in vocabulary order.
pub fn skills_in(text: &str) -> Vec<&'static str> {
    let l = format!(" {} ", text.to_lowercase());
    VOCAB
        .iter()
        .filter(|(_, al)| {
            al.iter().any(|a| {
                l.match_indices(a).any(|(i, _)| {
                    let before = l[..i].chars().next_back().unwrap_or(' ');
                    let after = l[i + a.len()..].chars().next().unwrap_or(' ');
                    let edge = |c: char| !c.is_alphanumeric() && c != '+' && c != '#' && c != '.';
                    (edge(before) || !a.chars().next().is_some_and(char::is_alphanumeric))
                        && (edge(after) || !a.chars().last().is_some_and(char::is_alphanumeric))
                })
            })
        })
        .map(|(n, _)| *n)
        .collect()
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Fact {
    pub skill: String,
    pub tier: String,
    pub claim: String,
    pub status: String,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Profile {
    pub facts: Vec<Fact>,
    pub months: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Cover {
    pub skill: String,
    /// The claim that covers it, if any.
    pub claim: Option<String>,
    pub tier: String,
    pub points: f64,
    /// Present but not verified yet: shown, scores 0.
    pub unverified: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ReqMatch {
    pub text: String,
    pub class: Class,
    pub covers: Vec<Cover>,
    pub years: Option<u32>,
    pub years_ok: Option<bool>,
    /// covered / partial / missing / unscored (no known skill or years in it)
    pub status: &'static str,
    pub points: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Match {
    pub items: Vec<ReqMatch>,
    pub required_coverage: Option<f64>,
    pub nice_coverage: Option<f64>,
    /// 0..1: required coverage first (0.8), nice-to-have second (0.2).
    pub skill_match: f64,
    pub missing: Vec<String>,
}

fn best(p: &Profile, skill: &str) -> Cover {
    let mut c = Cover { skill: skill.into(), claim: None, tier: "missing".into(), points: 0.0, unverified: None };
    for f in &p.facts {
        let (tier, direct) = if f.skill.eq_ignore_ascii_case(skill) {
            (f.tier.clone(), true)
        } else if IMPLIES.iter().any(|(a, b)| a.eq_ignore_ascii_case(&f.skill) && *b == skill) {
            ("implied".to_string(), false)
        } else {
            continue;
        };
        if f.status != "verified" {
            if direct && c.unverified.is_none() {
                c.unverified = Some(f.claim.clone());
            }
            continue;
        }
        let w = tier_weight(&tier);
        if w > c.points {
            c = Cover { skill: skill.into(), claim: Some(f.claim.clone()), tier, points: w, unverified: c.unverified };
        }
    }
    c
}

pub fn match_posting(parsed: &Parsed, p: &Profile) -> Match {
    let mut items = vec![];
    for r in &parsed.requirements {
        let covers: Vec<Cover> = skills_in(&r.text).into_iter().map(|s| best(p, s)).collect();
        let years_ok = r.years.map(|y| p.months >= y * 12);
        let mut parts: Vec<f64> = covers.iter().map(|c| c.points).collect();
        if let Some(ok) = years_ok {
            parts.push(if ok { 1.0 } else { 0.0 });
        }
        // An item naming alternatives ("Go or Kotlin") is met by its best skill; otherwise by the average.
        let alt = r.text.to_lowercase().contains(" or ");
        let points = if parts.is_empty() {
            0.0
        } else if alt {
            parts.iter().cloned().fold(0.0, f64::max)
        } else {
            parts.iter().sum::<f64>() / parts.len() as f64
        };
        let status = if parts.is_empty() {
            "unscored"
        } else if points >= 0.999 {
            "covered"
        } else if points > 0.0 {
            "partial"
        } else {
            "missing"
        };
        items.push(ReqMatch { text: r.text.clone(), class: r.class, covers, years: r.years, years_ok, status, points });
    }
    let cov = |pred: &dyn Fn(Class) -> bool| {
        let s: Vec<f64> = items.iter().filter(|i| pred(i.class) && i.status != "unscored").map(|i| i.points).collect();
        (!s.is_empty()).then(|| s.iter().sum::<f64>() / s.len() as f64)
    };
    let required_coverage = cov(&|c| c != Class::Nice);
    let nice_coverage = cov(&|c| c == Class::Nice);
    let skill_match = match (required_coverage, nice_coverage) {
        (Some(r), Some(n)) => 0.8 * r + 0.2 * n,
        (Some(r), None) => r,
        (None, Some(n)) => 0.5 * n,
        (None, None) => 0.0,
    };
    let mut missing: Vec<String> = vec![];
    for i in items.iter().filter(|i| i.class != Class::Nice) {
        for c in i.covers.iter().filter(|c| c.points == 0.0) {
            if !missing.contains(&c.skill) {
                missing.push(c.skill.clone());
            }
        }
        if i.years_ok == Some(false) {
            missing.push(format!("{}+ years", i.years.unwrap_or(0)));
        }
    }
    Match { items, required_coverage, nice_coverage, skill_match: (skill_match * 1000.0).round() / 1000.0, missing }
}
