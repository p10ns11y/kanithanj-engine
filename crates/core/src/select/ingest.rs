//! Ingest lane (det): a public job-board pull -> contract postings, dedupe, open check, source reliability.
//! Reliability is measured where the pull shows it; hire-rate yield is copied from source_rank.csv and labelled an estimate.
use crate::sweep::{normalise_url, sha256_hex, Posting};
use chrono::{DateTime, Duration, SecondsFormat};
use serde::Serialize;
use serde_json::Value;
use std::collections::BTreeMap;

/// Minimal RFC 4180 CSV: quoted cells, doubled quotes, commas inside quotes. Header row gives keys.
pub fn parse_csv(text: &str) -> Result<Vec<BTreeMap<String, String>>, String> {
    let mut rows: Vec<Vec<String>> = vec![];
    let (mut row, mut cell, mut q) = (vec![], String::new(), false);
    let mut it = text.chars().peekable();
    while let Some(c) = it.next() {
        match (c, q) {
            ('"', true) if it.peek() == Some(&'"') => {
                cell.push('"');
                it.next();
            }
            ('"', _) => q = !q,
            (',', false) => row.push(std::mem::take(&mut cell)),
            ('\n', false) => {
                row.push(std::mem::take(&mut cell));
                rows.push(std::mem::take(&mut row));
            }
            ('\r', false) => {}
            _ => cell.push(c),
        }
    }
    if !cell.is_empty() || !row.is_empty() {
        row.push(cell);
        rows.push(row);
    }
    let mut it = rows.into_iter();
    let head = it.next().ok_or("csv: empty")?;
    it.enumerate()
        .map(|(i, r)| {
            if r.len() != head.len() {
                return Err(format!("csv line {}: {} cells, header has {}", i + 2, r.len(), head.len()));
            }
            Ok(head.iter().cloned().zip(r).collect())
        })
        .collect()
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Duplicate {
    pub url: String,
    pub kept: String,
    pub reason: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SourceStat {
    pub name: String,
    pub kind: String,
    pub tier: String,
    pub boards_ok: usize,
    pub boards_total: usize,
    pub roles: usize,
    /// Measured share of reachable boards; None when the pull says nothing about this source.
    pub reliability: Option<f64>,
    pub reliability_basis: String,
    pub yield_estimate: String,
    pub yield_is_estimate: bool,
    pub yield_basis: String,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct IngestReport {
    pub postings: Vec<Posting>,
    pub duplicates: Vec<Duplicate>,
    pub failed_boards: Vec<String>,
    pub sources: Vec<SourceStat>,
}

const ATS_ROW: &str = "Ashby/Greenhouse public APIs";

fn norm(s: &str) -> String {
    s.to_lowercase().split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ")
}

/// `pull` = {"fetched", "boards_ok": {board: bool}, "roles": [{co, ats, title, loc, remote, age, url}]} (pull.py shape).
pub fn ingest(pull: &Value, source_rank_csv: &str) -> Result<IngestReport, String> {
    let fetched = pull["fetched"].as_str().ok_or("pull: fetched missing")?;
    let at = DateTime::parse_from_rfc3339(fetched).map_err(|e| format!("pull: fetched: {e}"))?;
    let boards = pull["boards_ok"].as_object().ok_or("pull: boards_ok missing")?;
    let roles = pull["roles"].as_array().ok_or("pull: roles[] missing")?;
    let mut out = IngestReport::default();
    let mut seen: BTreeMap<String, String> = BTreeMap::new();
    for (i, r) in roles.iter().enumerate() {
        let f = |k: &str| r[k].as_str().map(str::trim).unwrap_or_default().to_string();
        let (co, url, title, loc) = (f("co"), f("url"), f("title"), f("loc"));
        if co.is_empty() || url.is_empty() || title.is_empty() {
            return Err(format!("pull: role {i}: co, url and title are required"));
        }
        let age = r["age"].as_i64().ok_or(format!("pull: role {i}: age missing"))?;
        let nurl = normalise_url(&url);
        let key = format!("{co}|{}|{}", norm(&title), norm(&loc));
        if let Some(kept) = seen.get(&nurl) {
            out.duplicates.push(Duplicate { url, kept: kept.clone(), reason: "same_url".into() });
            continue;
        }
        if let Some(kept) = seen.get(&key) {
            out.duplicates.push(Duplicate { url, kept: kept.clone(), reason: "same_firm_title_location".into() });
            continue;
        }
        let tail: String = sha256_hex(&nurl).chars().take(10).collect();
        // Same normalised URL is a duplicate above, so the hash tail is unique per posting.
        let id = format!("{co}-{tail}");
        seen.insert(nurl.clone(), id.clone());
        seen.insert(key, id.clone());
        let published = (at - Duration::days(age)).to_rfc3339_opts(SecondsFormat::Secs, false);
        out.postings.push(Posting {
            posting_id: id,
            url: nurl,
            firm: co.clone(),
            title: title.clone(),
            source: f("ats"),
            fetched_at: fetched.into(),
            content_hash: sha256_hex(&format!("{co}|{title}|{loc}|{url}")),
            // Open = listed in this pull of a reachable board. A re-pull that misses it closes it.
            open: boards.get(&co).and_then(Value::as_bool).unwrap_or(true),
            published_at: Some(published),
            location: (!loc.is_empty()).then_some(loc),
            country: None,
            remote: r["remote"].as_bool(),
            work_permit: None,
            description: r["desc"].as_str().map(strip_html).filter(|d| !d.is_empty()),
            published_at_source: None,
            remote_from_se: None,
        });
    }
    out.failed_boards = boards.iter().filter(|(_, v)| v.as_bool() == Some(false)).map(|(k, _)| k.clone()).collect();
    let ok = boards.values().filter(|v| v.as_bool() == Some(true)).count();
    for row in parse_csv(source_rank_csv)? {
        let g = |k: &str| row.get(k).cloned().unwrap_or_default();
        let ats = g("source") == ATS_ROW;
        let y = g("success_yield_estimate");
        out.sources.push(SourceStat {
            name: g("source"),
            kind: g("type"),
            tier: g("quality_tier"),
            boards_ok: if ats { ok } else { 0 },
            boards_total: if ats { boards.len() } else { 0 },
            roles: if ats { out.postings.len() } else { 0 },
            reliability: (ats && !boards.is_empty()).then(|| ok as f64 / boards.len() as f64),
            reliability_basis: if ats {
                "measured: reachable boards / boards pulled".into()
            } else {
                "not measured by this pull".into()
            },
            yield_is_estimate: y != "n/a",
            yield_estimate: y,
            yield_basis: g("yield_basis"),
        });
    }
    Ok(out)
}

/// Drop HTML tags and collapse whitespace (Greenhouse `content` is HTML; Ashby `descriptionPlain` is text).
pub fn strip_html(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut tag = false;
    for c in s.chars() {
        match c {
            '<' => tag = true,
            '>' if tag => {
                tag = false;
                out.push(' ');
            }
            _ if !tag => out.push(c),
            _ => {}
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}
