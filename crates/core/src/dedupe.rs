//! Dedupe gate: one normalized company + role against the ledger and ATS confirmation mail.
//! Confirmation files hold metadata only. A line with an email or a body is refused.
use crate::rules::firm_key;
use crate::sweep::title_family;
use serde_json::Value;
use std::collections::BTreeMap;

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
    /// Why this row blocks. Names the status, including a missing or unknown one.
    pub reason: String,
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

/// A missing or unrecognised status blocks. Only `prepared` is a warning.
/// Comparison is case-insensitive. The reason names the status.
fn status_block_reason(status: &str, confirmation: bool) -> Option<String> {
    let raw = status.trim();
    let n = raw.to_ascii_lowercase();
    if confirmation {
        let label = if n.is_empty() { "applied" } else { n.as_str() };
        return Some(format!("status {label}"));
    }
    if n.is_empty() {
        return Some("status missing".into());
    }
    if n == "prepared" {
        return None;
    }
    if APPLIED.iter().any(|s| *s == n) {
        return Some(format!("status {n}"));
    }
    Some(format!("status unknown: {raw}"))
}

pub fn judge(q: &Query<'_>) -> Verdict {
    let mut v = Verdict::default();
    if q.evergreen {
        v.warnings.push(format!("evergreen: {} / {}", q.company, q.role));
    }
    let key = (dedupe_firm_key(q.company), dedupe_title_key(q.role));
    for p in q.ledger.iter().chain(q.confirmations.iter()) {
        if (dedupe_firm_key(&p.company), dedupe_title_key(&p.role)) != key {
            continue;
        }
        v.warnings.push(format!("seen before: {} / {} on {} from {}", p.company, p.role, p.date, p.source));
        if let Some(reason) = status_block_reason(&p.status, p.source.starts_with("ats-confirmation")) {
            v.blocks.push(Block { date: p.date.clone(), source: p.source.clone(), reason });
        }
    }
    v
}

pub fn parse_ledger(text: &str) -> Result<Vec<Prior>, String> {
    let mut out = vec![];
    // Last row for a link wins, so a later correction replaces an earlier status.
    let mut by_link: BTreeMap<String, usize> = BTreeMap::new();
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
        let prior = Prior {
            company,
            role,
            status: v["status"].as_str().unwrap_or("").to_string(),
            date,
            source: "ledger".into(),
        };
        let link = link_key(v["link"].as_str().unwrap_or(""));
        if !link.is_empty() {
            if let Some(&idx) = by_link.get(&link) {
                out[idx] = prior;
                continue;
            }
            by_link.insert(link, out.len());
        }
        out.push(prior);
    }
    Ok(out)
}

/// Latest-row identity: lowercase host, no trailing slash, no trailing `/application`.
fn link_key(raw: &str) -> String {
    let raw = raw.trim();
    if raw.is_empty() {
        return String::new();
    }
    let Some((scheme, rest)) = raw.split_once("://") else {
        return raw.to_string();
    };
    let (authority, path_and_more) = match rest.find('/') {
        Some(i) => (&rest[..i], &rest[i..]),
        None => (rest, ""),
    };
    let (userinfo, hostport) = match authority.rsplit_once('@') {
        Some((user, host)) => (Some(user), host),
        None => (None, authority),
    };
    let (host, port) = split_host_port(hostport);
    let (path, suffix) = match path_and_more.find(['?', '#']) {
        Some(i) => (&path_and_more[..i], &path_and_more[i..]),
        None => (path_and_more, ""),
    };
    let mut path = path.trim_end_matches('/').to_string();
    const APPLICATION: &str = "/application";
    if path.len() >= APPLICATION.len() && path.to_ascii_lowercase().ends_with(APPLICATION) {
        path.truncate(path.len() - APPLICATION.len());
        while path.ends_with('/') {
            path.pop();
        }
    }
    let user = userinfo.map(|u| format!("{u}@")).unwrap_or_default();
    format!("{scheme}://{user}{host}{port}{path}{suffix}")
}

fn split_host_port(hostport: &str) -> (String, String) {
    if hostport.starts_with('[') {
        if let Some(end) = hostport.find(']') {
            return (hostport[..=end].to_ascii_lowercase(), hostport[end + 1..].to_string());
        }
    }
    if let Some((host, port)) = hostport.rsplit_once(':') {
        if !port.is_empty() && port.chars().all(|c| c.is_ascii_digit()) {
            return (host.to_ascii_lowercase(), format!(":{port}"));
        }
    }
    (hostport.to_ascii_lowercase(), String::new())
}

const FORBIDDEN_EXACT: &[&str] = &["from", "to", "subject", "html", "text"];

/// Case-insensitive. Any key that contains `email` or `body` is refused, plus the exact mail keys.
fn forbidden_confirmation_key(key: &str) -> bool {
    let k = key.to_ascii_lowercase();
    k.contains("email") || k.contains("body") || FORBIDDEN_EXACT.contains(&k.as_str())
}

pub fn parse_confirmations(text: &str) -> Result<Vec<Prior>, String> {
    let mut out = vec![];
    for (i, line) in text.lines().enumerate() {
        if line.trim().is_empty() {
            continue;
        }
        let v: Value = serde_json::from_str(line).map_err(|e| format!("confirmations line {}: {e}", i + 1))?;
        let obj = v.as_object().ok_or_else(|| format!("confirmations line {}: object expected", i + 1))?;
        for key in obj.keys() {
            if forbidden_confirmation_key(key) {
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

/// Trailing place phrases stripped only for the dedupe title key. `title_family` itself is unchanged.
const PLACE_PHRASES: &[&str] = &[
    "remote",
    "hybrid",
    "onsite",
    "on-site",
    "on site",
    "worldwide",
    "emea",
    "stockholm",
    "sweden",
    "göteborg",
    "goteborg",
    "gothenburg",
    "malmö",
    "malmo",
    "berlin",
    "germany",
    "london",
    "united kingdom",
    "uk",
    "amsterdam",
    "netherlands",
    "new york",
    "san francisco",
    "united states",
    "usa",
    "us",
    "europe",
    "eu",
    "remote - eu",
];

fn norm_place(raw: &str) -> String {
    raw.trim()
        .trim_matches(|c: char| matches!(c, '.' | '(' | ')'))
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

fn is_place_phrase(raw: &str) -> bool {
    let n = norm_place(raw);
    if n.is_empty() {
        return false;
    }
    if PLACE_PHRASES.contains(&n.as_str()) {
        return true;
    }
    let parts: Vec<&str> = n.split(',').map(str::trim).filter(|s| !s.is_empty()).collect();
    parts.len() > 1 && parts.iter().all(|p| PLACE_PHRASES.contains(p))
}

fn strip_one_title_place(s: &str) -> String {
    let t = s.trim();
    if let Some(open) = t.rfind('(') {
        if t.ends_with(')') {
            let inner = &t[open + 1..t.len() - 1];
            if is_place_phrase(inner) {
                return t[..open].trim().to_string();
            }
        }
    }
    for sep in [" | ", " - ", ", "] {
        if let Some(i) = t.rfind(sep) {
            let tail = &t[i + sep.len()..];
            if is_place_phrase(tail) {
                return t[..i].trim().to_string();
            }
        }
    }
    if let Some((head, tail)) = t.rsplit_once(char::is_whitespace) {
        if is_place_phrase(tail) {
            return head.trim().to_string();
        }
    }
    t.to_string()
}

fn strip_title_places(title: &str) -> String {
    let mut s = title.trim().to_string();
    loop {
        let next = strip_one_title_place(&s);
        if next == s || next.trim().is_empty() {
            break;
        }
        s = next;
    }
    s
}

fn strip_firm_places(company: &str) -> String {
    let mut s = company.trim().to_string();
    loop {
        let t = s.trim();
        let Some(i) = t.rfind(',') else { break };
        if !is_place_phrase(t[i + 1..].trim()) {
            break;
        }
        let next = t[..i].trim().to_string();
        if next.is_empty() {
            break;
        }
        s = next;
    }
    s
}

fn dedupe_firm_key(company: &str) -> String {
    firm_key(&strip_firm_places(company))
}

fn dedupe_title_key(role: &str) -> String {
    title_family(&strip_title_places(role))
}

/// Same company and role under the dedupe keys (location suffixes and legal suffixes do not count).
pub fn same_pair(company: &str, role: &str, other_company: &str, other_role: &str) -> bool {
    dedupe_firm_key(company) == dedupe_firm_key(other_company) && dedupe_title_key(role) == dedupe_title_key(other_role)
}
