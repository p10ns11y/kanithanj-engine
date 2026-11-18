//! Job-index age and a single-posting check. One function for the CLI and MCP.
//! A posting the board body still lists is listed. Age is calendar days from the newest
//! posted date. This module does not fetch.
use chrono::NaiveDate;
use serde_json::Value;

/// Warn when the newest posting in the index is older than this many days.
pub const INDEX_WARN_DAYS: i64 = 7;

pub const REFRESH: &str = "refresh: live app POST /api/refresh (More, Get fresh jobs) reads the public job boards. This command does not fetch.";

const DATE_KEYS: [&str; 4] = ["posted_at", "published_at", "posted_date", "date"];

/// Same phrases as `kanithanj_app::postings::CLOSED_PHRASES`. An apply page that says one of these is closed.
const CLOSED: &[&str] = &[
    "no longer accepting applications",
    "position has been filled",
    "this job is no longer available",
    "this position is no longer available",
    "job not found",
    "annonsen är inte längre aktiv",
    "tjänsten är tillsatt",
    "ansökningstiden har gått ut",
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct IndexStatus {
    pub newest: Option<String>,
    pub age_days: Option<i64>,
    pub stale: bool,
    pub warning: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PostingReport {
    pub listed: bool,
    pub apply_status: &'static str,
}

/// Newest posted date in a jobs JSONL body, and how many calendar days it is behind `today` (`YYYY-MM-DD`).
pub fn index_status(lines: &str, today: &str, warn_after: i64) -> IndexStatus {
    let newest = lines.lines().filter_map(posted_day).max();
    let age_days = newest.as_deref().and_then(|d| calendar_days(d, today));
    let stale = age_days.is_some_and(|a| a > warn_after);
    let warning =
        if stale { age_days.map(|a| format!("job index is {a} days old (warn after {warn_after})")) } else { None };
    IndexStatus { newest, age_days, stale, warning }
}

pub fn format_index(s: &IndexStatus, json_out: bool, refresh: bool) -> String {
    if json_out {
        let v = serde_json::json!({
            "newest": s.newest,
            "age_days": s.age_days,
            "stale": s.stale,
            "warning": s.warning,
            "refresh": REFRESH,
        });
        return serde_json::to_string(&v).unwrap_or_else(|_| "{}".into()) + "\n";
    }
    let age = s.age_days.map(|n| format!("{n}d")).unwrap_or_else(|| "undated".into());
    let mut o = String::new();
    if refresh {
        o.push_str("refresh\n");
    }
    o.push_str(&format!("index newest {} age {age}\n", s.newest.as_deref().unwrap_or("none")));
    if let Some(w) = &s.warning {
        o.push_str(&format!("warning: {w}\n"));
    }
    o.push_str(REFRESH);
    o.push('\n');
    o
}

/// Public Ashby reads for one posting URL: the job-board JSON, then the page itself.
/// Only `jobs.ashbyhq.com/{board}/{id}`. A bare id has no board, so it needs local files.
pub fn ashby_read_urls(url: &str) -> Result<(String, String), String> {
    let hint = "posting-check: pass --board and --apply, or a https://jobs.ashbyhq.com/{board}/{id} URL";
    let rest = url.trim().trim_start_matches("https://").trim_start_matches("http://");
    let (host, path) = rest.split_once('/').ok_or(hint)?;
    let host = host.split('?').next().unwrap_or(host);
    if host != "jobs.ashbyhq.com" {
        return Err(hint.into());
    }
    let path = path.split(['?', '#']).next().unwrap_or(path);
    let mut parts = path.split('/').filter(|p| !p.is_empty() && *p != "application" && *p != "apply");
    let board = parts.next().ok_or(hint)?;
    let id = parts.next().ok_or(hint)?;
    let ok = |s: &str| !s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if !ok(board) || !ok(id) {
        return Err(hint.into());
    }
    Ok((
        format!("https://api.ashbyhq.com/posting-api/job-board/{board}"),
        format!("https://jobs.ashbyhq.com/{board}/{id}"),
    ))
}

/// `board` is a jobs array or `{"jobs":[...]}`. `url_or_id` matches `id`, `jobUrl`, `applyUrl` or `url`.
/// `apply_html` is the apply page body. No network.
pub fn posting_check(url_or_id: &str, board: &str, apply_html: &str) -> Result<PostingReport, String> {
    let v: Value = serde_json::from_str(board).map_err(|e| format!("board: {e}"))?;
    let jobs = v.get("jobs").cloned().unwrap_or(v);
    let arr = jobs.as_array().ok_or("board: expected a jobs array")?;
    let listed = arr.iter().any(|j| job_hit(j, url_or_id) && listed_flag(j));
    Ok(PostingReport { listed, apply_status: apply_status(apply_html) })
}

pub fn format_posting(r: &PostingReport) -> String {
    format!("listed {}\napply {}\n", if r.listed { "yes" } else { "no" }, r.apply_status)
}

fn posted_day(line: &str) -> Option<String> {
    let v: Value = serde_json::from_str(line).ok()?;
    DATE_KEYS.iter().find_map(|k| v.get(*k).and_then(|x| x.as_str()).and_then(day))
}

fn day(s: &str) -> Option<String> {
    let s = s.get(..10)?;
    NaiveDate::parse_from_str(s, "%Y-%m-%d").ok()?;
    Some(s.to_string())
}

fn calendar_days(posted: &str, today: &str) -> Option<i64> {
    let d = |s: &str| NaiveDate::parse_from_str(s.get(..10)?, "%Y-%m-%d").ok();
    Some((d(today)? - d(posted)?).num_days())
}

fn listed_flag(j: &Value) -> bool {
    j.get("isListed").and_then(|v| v.as_bool()).unwrap_or(true)
}

fn job_hit(j: &Value, needle: &str) -> bool {
    if needle.is_empty() {
        return false;
    }
    if let Some(id) = j.get("id").and_then(|v| v.as_str()) {
        if !id.is_empty() && (needle == id || needle.contains(id)) {
            return true;
        }
    }
    for k in ["jobUrl", "applyUrl", "url"] {
        if let Some(u) = j.get(k).and_then(|v| v.as_str()) {
            if !u.is_empty() && (u == needle || needle.contains(u)) {
                return true;
            }
        }
    }
    false
}

fn apply_status(html: &str) -> &'static str {
    let l = html.to_lowercase();
    if CLOSED.iter().any(|p| l.contains(p)) {
        "closed"
    } else if l.contains("<form") || l.contains("application-form") {
        "open"
    } else {
        "unknown"
    }
}
