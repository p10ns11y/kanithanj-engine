//! Sweep lane (det): parse known ATS shapes into postings, exact dedupe, open check. No network.
use crate::time::parse_ts;
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;
use std::sync::OnceLock;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Posting {
    pub posting_id: String,
    pub url: String,
    pub firm: String,
    pub title: String,
    pub source: String,
    pub fetched_at: String,
    pub content_hash: String,
    pub open: bool,
    pub published_at: Option<String>,
    pub location: Option<String>,
    pub country: Option<String>,
    pub remote: Option<bool>,
    /// "yes" | "no" | "unknown"
    pub work_permit: Option<String>,
    /// Plain posting text when the source gives it (public employer text).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// How `published_at` was obtained: "read" (the board's own date) or "derived" (worked out, e.g. from a
    /// relative age or a note). None = "read" when published_at comes from the board pull.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub published_at_source: Option<String>,
    /// Can the role be done remotely from Sweden? Some(true/false) when the posting or pack says so; None = not
    /// stated (a remote posting whose title or location names EMEA/Europe/EU counts as yes; otherwise unknown).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub remote_from_se: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Dropped {
    pub reason: String,
    pub posting_id: Option<String>,
    pub source: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct Swept {
    pub accepted: Vec<Posting>,
    pub dropped: Vec<Dropped>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Source {
    pub kind: String,
    #[serde(default)]
    pub firm: String,
    pub path: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SweepConfig {
    pub sources: Vec<Source>,
    #[serde(default)]
    pub work_permit_by_country: BTreeMap<String, String>,
}

/// One posting as an adapter sees it, before identity and permit are assigned.
#[derive(Debug, Clone, Serialize)]
struct Draft {
    url: String,
    firm: String,
    title: String,
    published_at: Option<String>,
    location: Option<String>,
    country_hint: Option<String>,
    open: bool,
    remote: Option<bool>,
}

fn re(cell: &'static OnceLock<Regex>, pat: &str) -> &'static Regex {
    cell.get_or_init(|| Regex::new(pat).expect("static regex"))
}

pub fn sha256_hex(s: &str) -> String {
    Sha256::digest(s.as_bytes()).iter().map(|b| format!("{b:02x}")).collect()
}

fn is_tracking(k: &str) -> bool {
    static R: OnceLock<Regex> = OnceLock::new();
    re(&R, r"(?i)^(utm_.*|gh_src|ref|source|lever-source.*)$").is_match(k)
}

/// Lowercase scheme/host, drop `www.`, trailing slash, fragment and tracking params; sort the rest.
pub fn normalise_url(u: &str) -> String {
    let Ok(p) = url::Url::parse(u.trim()) else {
        return u.trim().to_lowercase();
    };
    let host = p.host_str().unwrap_or_default();
    let host = host.strip_prefix("www.").unwrap_or(host);
    let port = p.port().map(|x| format!(":{x}")).unwrap_or_default();
    let path = p.path().trim_end_matches('/');
    let path = if path.is_empty() { "/" } else { path };
    let mut q: Vec<(String, String)> =
        p.query_pairs().filter(|(k, _)| !is_tracking(k)).map(|(k, v)| (k.into_owned(), v.into_owned())).collect();
    q.sort();
    let query = url::form_urlencoded::Serializer::new(String::new()).extend_pairs(q).finish();
    let sep = if query.is_empty() { "" } else { "?" };
    format!("{}://{host}{port}{path}{sep}{query}", p.scheme())
}

fn norm(s: &str) -> String {
    static R: OnceLock<Regex> = OnceLock::new();
    let s = re(&R, r"[^\w\s]").replace_all(&s.to_lowercase(), " ").into_owned();
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Title with seniority words removed, for same-role matching.
pub fn title_family(title: &str) -> String {
    static R: OnceLock<Regex> = OnceLock::new();
    let t = norm(title);
    let t = re(&R, r"\b(senior|sr|junior|jr|staff|principal|lead|ii|iii|i)\b").replace_all(&t, " ").into_owned();
    t.split_whitespace().collect::<Vec<_>>().join(" ")
}

const COUNTRIES: [(&str, &str); 14] = [
    ("stockholm", "SE"),
    ("sweden", "SE"),
    ("göteborg", "SE"),
    ("malmö", "SE"),
    ("berlin", "DE"),
    ("germany", "DE"),
    ("london", "GB"),
    ("united kingdom", "GB"),
    ("amsterdam", "NL"),
    ("new york", "US"),
    ("san francisco", "US"),
    ("united states", "US"),
    ("remote - eu", "EU"),
    ("europe", "EU"),
];

fn country(loc: Option<&str>) -> Option<String> {
    let l = loc?.to_lowercase();
    COUNTRIES.iter().find(|(k, _)| l.contains(k)).map(|(_, v)| v.to_string())
}

fn s(v: &Value) -> Option<String> {
    v.as_str().map(String::from)
}

fn adapter(kind: &str, d: &Value, firm: &str) -> Option<Vec<Draft>> {
    let rows = |v: &Value| v.as_array().cloned().unwrap_or_default();
    let mk = |url: &Value, title: &Value, published_at, location: Option<String>, open, remote| Draft {
        url: s(url).unwrap_or_default(),
        firm: firm.into(),
        title: s(title).unwrap_or_default(),
        published_at,
        location,
        country_hint: None,
        open,
        remote,
    };
    let out = match kind {
        "greenhouse" => rows(&d["jobs"])
            .iter()
            .map(|j| {
                let loc = s(&j["location"]["name"]);
                let remote = loc.as_deref().map(|l| l.to_lowercase().contains("remote"));
                mk(&j["absolute_url"], &j["title"], s(&j["updated_at"]), loc, true, remote.or(Some(false)))
            })
            .collect(),
        "lever" => rows(d)
            .iter()
            .map(|j| {
                let pubd = j["createdAt"]
                    .as_i64()
                    .and_then(chrono::DateTime::from_timestamp_millis)
                    .map(|t| t.format("%Y-%m-%dT%H:%M:%S%:z").to_string());
                let open = j["state"].as_str().unwrap_or("published") == "published";
                let remote = Some(j["workplaceType"] == "remote");
                mk(&j["hostedUrl"], &j["text"], pubd, s(&j["categories"]["location"]), open, remote)
            })
            .collect(),
        "ashby" => rows(&d["jobs"])
            .iter()
            .map(|j| {
                let open = j["isListed"].as_bool().unwrap_or(true);
                let remote = Some(j["isRemote"].as_bool().unwrap_or(false));
                mk(&j["jobUrl"], &j["title"], s(&j["publishedAt"]), s(&j["location"]), open, remote)
            })
            .collect(),
        "teamtailor" => rows(&d["data"])
            .iter()
            .map(|j| {
                let a = &j["attributes"];
                let open = a["status"].as_str().unwrap_or("open") == "open";
                let remote = Some(a["remote-status"] == "fully");
                mk(&j["links"]["careersite-job-url"], &a["title"], s(&a["created-at"]), s(&a["location"]), open, remote)
            })
            .collect(),
        "platsbanken" => rows(&d["hits"])
            .iter()
            .map(|j| {
                let open = !j["removed"].as_bool().unwrap_or(false);
                let mut dr = mk(
                    &j["webpage_url"],
                    &j["headline"],
                    s(&j["publication_date"]),
                    s(&j["workplace_address"]["municipality"]),
                    open,
                    None,
                );
                if let Some(e) = s(&j["employer"]["name"]) {
                    dr.firm = e;
                }
                dr.country_hint = Some("SE".into());
                dr
            })
            .collect(),
        _ => return None,
    };
    Some(out)
}

/// Sweep already-fetched source documents: `(source, parsed JSON)` pairs.
pub fn sweep(docs: &[(Source, Value)], fetched_at: &str, permit: &BTreeMap<String, String>) -> Swept {
    let (mut seen_url, mut seen_tf) = (BTreeSet::new(), BTreeSet::new());
    let mut out = Swept::default();
    for (src, doc) in docs {
        let Some(drafts) = adapter(&src.kind, doc, &src.firm) else {
            out.dropped.push(Dropped {
                reason: "unknown_shape".into(),
                posting_id: None,
                source: Some(src.path.clone()),
            });
            continue;
        };
        for d in drafts {
            let nurl = normalise_url(&d.url);
            let (uk, tk) = (sha256_hex(&nurl), sha256_hex(&format!("{}|{}", norm(&d.title), norm(&d.firm))));
            let pid = format!("p-{}", &uk[..12]);
            if seen_url.contains(&uk) || seen_tf.contains(&tk) {
                out.dropped.push(Dropped { reason: "duplicate_exact".into(), posting_id: Some(pid), source: None });
                continue;
            }
            seen_url.insert(uk);
            seen_tf.insert(tk);
            if !d.open {
                out.dropped.push(Dropped { reason: "closed".into(), posting_id: Some(pid), source: None });
                continue;
            }
            let c = d.country_hint.clone().or_else(|| country(d.location.as_deref()));
            let wp = c.as_ref().map(|c| permit.get(c).cloned().unwrap_or_else(|| "unknown".into()));
            out.accepted.push(Posting {
                posting_id: pid,
                url: nurl,
                content_hash: sha256_hex(&json!(d).to_string()),
                firm: d.firm,
                title: d.title,
                source: src.kind.clone(),
                fetched_at: fetched_at.into(),
                open: d.open,
                published_at: d.published_at,
                location: d.location,
                country: c,
                remote: d.remote,
                work_permit: Some(wp.unwrap_or_else(|| "unknown".into())),
                description: None,
                published_at_source: None,
                remote_from_se: None,
            });
        }
    }
    out
}

/// Read a `sources.json` config and its local fixture files (paths relative to the config).
pub fn sweep_config(cfg_path: &Path, fetched_at: &str) -> Result<Swept, String> {
    parse_ts(fetched_at)?;
    let cfg: SweepConfig = serde_json::from_str(&std::fs::read_to_string(cfg_path).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    let base = cfg_path.parent().unwrap_or(Path::new("."));
    let mut docs = vec![];
    for src in cfg.sources {
        let text = std::fs::read_to_string(base.join(&src.path)).map_err(|e| format!("{}: {e}", src.path))?;
        docs.push((src, serde_json::from_str(&text).map_err(|e| e.to_string())?));
    }
    Ok(sweep(&docs, fetched_at, &cfg.work_permit_by_country))
}
