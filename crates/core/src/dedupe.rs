//! Dedupe gate: one normalized company + role against the ledger and ATS confirmation mail.
//! Confirmation files hold metadata only. A line with an email or a body is refused.
use crate::rules::firm_key;
use crate::sweep::title_family;
use serde_json::Value;

#[derive(Debug, Clone, PartialEq)]
pub struct Prior {
    pub company: String,
    pub role: String,
    pub status: String,
    pub date: String,
    pub source: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Block {
    pub date: String,
    pub source: String,
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct Verdict {
    pub blocks: Vec<Block>,
    pub warnings: Vec<String>,
}

pub struct Query<'a> {
    pub company: &'a str,
    pub role: &'a str,
    pub evergreen: bool,
    pub ledger: &'a [Prior],
    pub confirmations: &'a [Prior],
}

const APPLIED: &[&str] =
    &["submitted", "applied", "interview", "interviewed", "rejected", "offer", "hired", "in_flight"];

pub fn judge(q: &Query<'_>) -> Verdict {
    let mut v = Verdict::default();
    if q.evergreen {
        v.warnings.push(format!("evergreen: {} / {}", q.company, q.role));
    }
    let key = (firm_key(q.company), title_family(q.role));
    for p in q.ledger.iter().chain(q.confirmations.iter()) {
        if (firm_key(&p.company), title_family(&p.role)) != key {
            continue;
        }
        v.warnings.push(format!("seen before: {} / {} on {} from {}", p.company, p.role, p.date, p.source));
        let applied = p.source.starts_with("ats-confirmation") || APPLIED.contains(&p.status.as_str());
        if applied {
            v.blocks.push(Block { date: p.date.clone(), source: p.source.clone() });
        }
    }
    v
}

pub fn parse_ledger(text: &str) -> Result<Vec<Prior>, String> {
    let mut out = vec![];
    for (i, line) in text.lines().enumerate() {
        if line.trim().is_empty() {
            continue;
        }
        let v: Value = serde_json::from_str(line).map_err(|e| format!("ledger line {}: {e}", i + 1))?;
        let company = v["company"].as_str().unwrap_or("").trim().to_string();
        let role = v["role"].as_str().unwrap_or("").trim().to_string();
        if company.is_empty() || role.is_empty() {
            return Err(format!("ledger line {}: company and role are required", i + 1));
        }
        let date = v["submit_time"].as_str().map(|s| s.chars().take(10).collect()).unwrap_or_else(|| "undated".into());
        out.push(Prior {
            company,
            role,
            status: v["status"].as_str().unwrap_or("").to_string(),
            date,
            source: "ledger".into(),
        });
    }
    Ok(out)
}

const FORBIDDEN: &[&str] = &["email", "body", "from", "to", "subject", "html", "text"];

pub fn parse_confirmations(text: &str) -> Result<Vec<Prior>, String> {
    let mut out = vec![];
    for (i, line) in text.lines().enumerate() {
        if line.trim().is_empty() {
            continue;
        }
        let v: Value = serde_json::from_str(line).map_err(|e| format!("confirmations line {}: {e}", i + 1))?;
        let obj = v.as_object().ok_or_else(|| format!("confirmations line {}: object expected", i + 1))?;
        for key in FORBIDDEN {
            if obj.contains_key(*key) {
                return Err(format!("confirmations line {}: forbidden key {key}", i + 1));
            }
        }
        let need = |k: &str| -> Result<String, String> {
            obj.get(k)
                .and_then(|x| x.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .ok_or_else(|| format!("confirmations line {}: {k} is required", i + 1))
        };
        let ats = need("ats")?;
        out.push(Prior {
            company: need("company")?,
            role: need("role")?,
            status: "applied".into(),
            date: need("received")?,
            source: format!("ats-confirmation {ats}"),
        });
        let _ = need("message_id")?;
    }
    Ok(out)
}
