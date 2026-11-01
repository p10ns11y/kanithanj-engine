//! Company audit (scam risk and due diligence) lookup. Contract: Ensembly's
//! `ensembly apps audit [--store F] status <domain-or-company>` (exit 0 pass, 3 flag, 4 block,
//! 5 unaudited/stale) or the same rows read straight from company-audits.jsonl.
//! Every error is fail-closed: callers treat Err as "may not approve / sign / start".
use chrono::{DateTime, FixedOffset};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

pub const STALE_AFTER_DAYS: i64 = 30;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Verdict {
    Pass,
    Flag,
    Block,
    Unaudited,
    Stale,
}

impl Verdict {
    pub fn as_str(self) -> &'static str {
        match self {
            Verdict::Pass => "pass",
            Verdict::Flag => "flag",
            Verdict::Block => "block",
            Verdict::Unaudited => "unaudited",
            Verdict::Stale => "stale",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Info {
    pub verdict: Verdict,
    #[serde(default)]
    pub audited_at: Option<String>,
    #[serde(default)]
    pub reasons: Vec<String>,
    #[serde(default)]
    pub evidence: Vec<String>,
    /// Apply URL the auditor checked (from the store row), if any.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub apply_url: Option<String>,
}

/// Job-board hosts whose first path segment names the employer's board.
const ATS_HOSTS: &[&str] = &[
    "jobs.ashbyhq.com",
    "jobs.lever.co",
    "jobs.eu.lever.co",
    "boards.greenhouse.io",
    "job-boards.greenhouse.io",
    "job-boards.eu.greenhouse.io",
    "apply.workable.com",
];

fn board(link: &str) -> Option<(String, String)> {
    let host = canonical_domain(link);
    if !ATS_HOSTS.contains(&host.as_str()) {
        return None;
    }
    let rest = link.trim().split_once("://").map(|(_, r)| r).unwrap_or(link.trim());
    let slug = rest.split(['/', '?', '#']).nth(1).unwrap_or("").to_lowercase();
    Some((host, slug))
}

fn alnum(s: &str) -> String {
    s.chars().filter(char::is_ascii_alphanumeric).collect::<String>().to_lowercase()
}

/// The pack's `Domain:` must belong to the posting it applies to: on a job board, the board
/// slug must equal the domain's first label (or the audited apply_url must be on the same
/// board); on an own site, the host must be the domain or a subdomain of it.
pub fn org_binding(domain: &str, link: &str, audited_apply_url: Option<&str>) -> Result<(), String> {
    let d = canonical_domain(domain);
    let host = canonical_domain(link);
    match board(link) {
        Some((h, slug)) => {
            if audited_apply_url.and_then(board).is_some_and(|b| b == (h.clone(), slug.clone())) {
                return Ok(());
            }
            let label = d.split('.').next().unwrap_or("");
            if !slug.is_empty() && alnum(label) == alnum(&slug) {
                return Ok(());
            }
            Err(format!(
                "Domain: {d} does not match the apply link's {h} board {slug:?} (and the audited apply_url does not vouch for it)"
            ))
        }
        None if host == d || host.ends_with(&format!(".{d}")) => Ok(()),
        None => Err(format!("Domain: {d} does not match the apply link host {host}")),
    }
}

pub trait AuditSource {
    /// `key` = canonical domain when the pack has one, else the company name.
    fn status(&self, key: &str, now: DateTime<FixedOffset>) -> Result<Info, String>;
}

/// May an entry with this audit be approved / signed / started?
pub fn allows(info: &Info, flags_reviewed: bool) -> Result<(), String> {
    match info.verdict {
        Verdict::Pass => Ok(()),
        Verdict::Flag if flags_reviewed => Ok(()),
        Verdict::Flag => Err("company audit is flag: tick \"I reviewed the flags\" first".into()),
        v => Err(format!("company audit is {}: not approvable", v.as_str())),
    }
}

/// Company-name match key: lowercase, a trailing "(...)" dropped, so "Acme (Parent)" == "Acme".
pub fn name_key(s: &str) -> String {
    let s = s.trim();
    let s = match (s.ends_with(')'), s.rfind(" (")) {
        (true, Some(i)) => &s[..i],
        _ => s,
    };
    s.trim().to_lowercase()
}

pub fn canonical_domain(s: &str) -> String {
    let s = s.trim().to_lowercase();
    let s = s.split_once("://").map(|(_, r)| r.to_string()).unwrap_or(s);
    let host = s.split(['/', '?', '#']).next().unwrap_or("");
    // Strip `user[:pw]@` like Ensembly's company_audit::canonical_domain.
    let host = host.rsplit('@').next().unwrap_or(host);
    let host = host.split(':').next().unwrap_or(host).trim_end_matches('.');
    host.strip_prefix("www.").unwrap_or(host).to_string()
}

/// Reads company-audits.jsonl directly (same rules as Ensembly: last row per domain wins,
/// older than 30 days = stale). Missing or unreadable file = Err.
pub struct JsonlSource {
    pub path: PathBuf,
}

#[derive(Deserialize)]
struct Row {
    company: String,
    domain: String,
    #[serde(default)]
    apply_url: Option<String>,
    verdict: Verdict,
    #[serde(default)]
    checks: Vec<Check>,
    audited_at: String,
}
#[derive(Deserialize)]
struct Check {
    id: String,
    result: String,
    #[serde(default)]
    note: String,
    #[serde(default)]
    sources: Vec<String>,
}

impl JsonlSource {
    /// Current rows: last row per canonical domain wins. Missing/garbage store = Err.
    fn current(&self) -> Result<Vec<Row>, String> {
        let text = std::fs::read_to_string(&self.path)
            .map_err(|e| format!("audit store {} unreadable: {e}", self.path.display()))?;
        let mut cur: Vec<Row> = Vec::new();
        for (i, l) in text.lines().enumerate().filter(|(_, l)| !l.trim().is_empty()) {
            let r: Row = serde_json::from_str(l).map_err(|e| format!("audit store line {}: {e}", i + 1))?;
            if !matches!(r.verdict, Verdict::Pass | Verdict::Flag | Verdict::Block) {
                return Err(format!("audit store line {}: stored verdict must be pass/flag/block", i + 1));
            }
            let d = canonical_domain(&r.domain);
            cur.retain(|o| canonical_domain(&o.domain) != d);
            cur.push(r);
        }
        Ok(cur)
    }

    /// The one audited domain that owns this apply link under `org_binding` (board slug ==
    /// domain label, or the row's audited apply_url is on the same board; own site = domain or
    /// subdomain). None or several = Err (never guess).
    pub fn domain_for_link(&self, link: &str) -> Result<String, String> {
        let mut ds: Vec<String> = self
            .current()?
            .iter()
            .filter(|r| org_binding(&r.domain, link, r.apply_url.as_deref()).is_ok())
            .map(|r| canonical_domain(&r.domain))
            .collect();
        ds.sort();
        ds.dedup();
        match ds.len() {
            1 => Ok(ds.remove(0)),
            0 => Err(format!("no audited domain owns {link}")),
            _ => Err(format!("several audited domains match {link}: {}", ds.join(", "))),
        }
    }
}

impl AuditSource for JsonlSource {
    fn status(&self, key: &str, now: DateTime<FixedOffset>) -> Result<Info, String> {
        let cur = self.current()?;
        let k = key.trim();
        let ts = |r: &Row| DateTime::parse_from_rfc3339(&r.audited_at).map(|t| t.timestamp()).unwrap_or(i64::MIN);
        let hit = if k.contains('.') {
            let d = canonical_domain(k);
            cur.into_iter().find(|r| canonical_domain(&r.domain) == d)
        } else {
            let q = name_key(k);
            let hits: Vec<Row> = cur.into_iter().filter(|r| name_key(&r.company) == q).collect();
            if hits.len() > 1 {
                let ds: Vec<String> = hits.iter().map(|r| canonical_domain(&r.domain)).collect();
                return Err(format!(
                    "company name {k:?} is ambiguous in the audit store ({}): add a 'Domain:' line to PACK.md",
                    ds.join(", ")
                ));
            }
            hits.into_iter().max_by_key(ts)
        };
        let Some(r) = hit else {
            return Ok(Info {
                verdict: Verdict::Unaudited,
                audited_at: None,
                reasons: vec![],
                evidence: vec![],
                apply_url: None,
            });
        };
        let at =
            DateTime::parse_from_rfc3339(&r.audited_at).map_err(|e| format!("audited_at {:?}: {e}", r.audited_at))?;
        let verdict = if now.signed_duration_since(at) > chrono::Duration::days(STALE_AFTER_DAYS) {
            Verdict::Stale
        } else {
            r.verdict
        };
        let reasons = r.checks.iter().filter(|c| c.result != "pass").map(|c| format!("{}: {}", c.id, c.note)).collect();
        let mut evidence: Vec<String> = r.checks.iter().flat_map(|c| c.sources.clone()).collect();
        let mut seen = std::collections::BTreeSet::new();
        evidence.retain(|u| seen.insert(u.clone()));
        Ok(Info { verdict, audited_at: Some(r.audited_at), reasons, evidence, apply_url: r.apply_url })
    }
}

/// Shells out to `<bin> apps audit [--store <jsonl>] status <key>` (prints JSON).
pub struct CliSource {
    pub bin: PathBuf,
    pub store: Option<PathBuf>,
}

impl AuditSource for CliSource {
    fn status(&self, key: &str, _now: DateTime<FixedOffset>) -> Result<Info, String> {
        let mut cmd = std::process::Command::new(&self.bin);
        cmd.args(["apps", "audit"]);
        if let Some(st) = &self.store {
            cmd.arg("--store").arg(st);
        }
        let out = cmd
            .args(["status", key])
            .output()
            .map_err(|e| format!("audit CLI {} unavailable: {e}", self.bin.display()))?;
        let code = out.status.code().unwrap_or(-1);
        let want = match code {
            0 => vec![Verdict::Pass],
            3 => vec![Verdict::Flag],
            4 => vec![Verdict::Block],
            5 => vec![Verdict::Unaudited, Verdict::Stale],
            _ => {
                return Err(format!("audit CLI failed (exit {code}): {}", String::from_utf8_lossy(&out.stderr).trim()))
            }
        };
        let info: Info = serde_json::from_slice(&out.stdout).map_err(|e| format!("audit CLI output: {e}"))?;
        if !want.contains(&info.verdict) {
            return Err(format!("audit CLI exit {code} disagrees with verdict {}", info.verdict.as_str()));
        }
        Ok(info)
    }
}

/// The company audit store every command uses, and where its path came from.
#[derive(Debug, Clone)]
pub struct Store {
    pub path: PathBuf,
    pub from: &'static str,
}

/// THE store resolver for preview, sign, gate and (through the gate) the filler:
/// `--audits`, else `$KANITHANJ_AUDITS`, else `$KANITHANJ_AUDIT_STORE` (both env set and
/// different = error). No default: a working-copy-relative store silently differs between
/// machines. A configured path that is not a file is an error (fail closed).
pub fn resolve_store(flag: Option<PathBuf>, env: &dyn Fn(&str) -> Option<String>) -> Result<Store, String> {
    let get = |k: &str| env(k).filter(|v| !v.trim().is_empty());
    let (path, from) = match (flag, get("KANITHANJ_AUDITS"), get("KANITHANJ_AUDIT_STORE")) {
        (Some(p), _, _) => (p, "--audits"),
        (None, Some(a), Some(b)) if a != b => {
            return Err(format!("KANITHANJ_AUDITS ({a}) and KANITHANJ_AUDIT_STORE ({b}) disagree: set one"))
        }
        (None, Some(a), _) => (PathBuf::from(a), "$KANITHANJ_AUDITS"),
        (None, None, Some(b)) => (PathBuf::from(b), "$KANITHANJ_AUDIT_STORE"),
        (None, None, None) => {
            return Err(
                "no company audit store configured: pass --audits <company-audits.jsonl> or set KANITHANJ_AUDITS"
                    .into(),
            )
        }
    };
    if !path.is_file() {
        return Err(format!("company audit store {} (from {from}) is missing", path.display()));
    }
    let path = std::fs::canonicalize(&path).map_err(|e| format!("{}: {e}", path.display()))?;
    Ok(Store { path, from })
}

/// Stand-in source when the store could not be resolved: every lookup fails (closed).
pub struct Unavailable(pub String);
impl AuditSource for Unavailable {
    fn status(&self, _key: &str, _now: DateTime<FixedOffset>) -> Result<Info, String> {
        Err(self.0.clone())
    }
}

pub fn jsonl(path: &Path) -> JsonlSource {
    JsonlSource { path: path.to_path_buf() }
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use std::collections::HashMap;

    /// Test fake: fixed answers per key; unknown key = unaudited; `broken` = store error.
    pub struct Fake(pub HashMap<String, Info>, pub bool);
    impl AuditSource for Fake {
        fn status(&self, key: &str, _now: DateTime<FixedOffset>) -> Result<Info, String> {
            if self.1 {
                return Err("audit store unreadable".into());
            }
            Ok(self.0.get(key).cloned().unwrap_or(Info {
                verdict: Verdict::Unaudited,
                audited_at: None,
                reasons: vec![],
                evidence: vec![],
                apply_url: None,
            }))
        }
    }
    pub fn info(v: Verdict) -> Info {
        Info {
            verdict: v,
            audited_at: Some("2026-10-27T01:00:00+01:00".into()),
            reasons: vec![],
            evidence: vec![],
            apply_url: None,
        }
    }
    fn now() -> DateTime<FixedOffset> {
        DateTime::parse_from_rfc3339("2026-10-27T10:00:00+01:00").unwrap()
    }

    /// Shared with ensembly-kernel company_audit.rs (keep the two lists identical).
    pub const DOMAIN_VECTORS: &[(&str, &str)] = &[
        ("https://x@acme.example/", "acme.example"),
        ("https://user:pw@www.Acme.Example:8443/jobs?a=1#f", "acme.example"),
        (" HTTPS://www.Northwind.Example.test/jobs?x=1 ", "northwind.example.test"),
        ("northwind.example.test.", "northwind.example.test"),
        ("jobs.acme.example/apply", "jobs.acme.example"),
    ];

    #[test]
    fn canonical_domain_shared_vectors() {
        assert!(!DOMAIN_VECTORS.is_empty());
        for (i, o) in DOMAIN_VECTORS {
            assert_eq!(canonical_domain(i), *o, "input {i:?}");
        }
    }

    #[test]
    fn allows_only_pass_or_reviewed_flag() {
        assert!(allows(&info(Verdict::Pass), false).is_ok());
        assert!(allows(&info(Verdict::Flag), false).unwrap_err().contains("reviewed"));
        assert!(allows(&info(Verdict::Flag), true).is_ok());
        for v in [Verdict::Block, Verdict::Unaudited, Verdict::Stale] {
            let e = allows(&info(v), true).unwrap_err();
            assert!(e.contains(v.as_str()), "{e}");
        }
    }

    const ROWS: &str = r#"{"company":"Northwind Robotics","domain":"northwind.example","verdict":"flag","checks":[{"id":"domain_age","result":"flag","note":"domain registered 2026","sources":["https://whois.example/northwind"]}],"audited_at":"2026-10-26T22:00:00+01:00","audited_by":"t"}
{"company":"Northwind Robotics","domain":"https://www.northwind.example/","verdict":"pass","checks":[{"id":"apply_domain","result":"pass","note":"ok","sources":["https://northwind.example/careers"]}],"audited_at":"2026-10-27T01:00:00+01:00","audited_by":"t"}
{"company":"Old Co","domain":"old.example","verdict":"pass","checks":[],"audited_at":"2026-09-01T10:00:00+02:00","audited_by":"t"}
{"company":"Bad Co","domain":"bad.example","verdict":"block","checks":[{"id":"payment_id_ask","result":"block","note":"asks for payment","sources":["https://bad.example/apply"]}],"audited_at":"2026-10-27T01:00:00+01:00","audited_by":"t"}
"#;

    #[test]
    fn jsonl_last_row_per_domain_wins_by_domain_or_company() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("a.jsonl");
        std::fs::write(&p, ROWS).unwrap();
        let s = jsonl(&p);
        let a = s.status("northwind.example", now()).unwrap();
        assert_eq!(a.verdict, Verdict::Pass);
        assert_eq!(a.evidence, vec!["https://northwind.example/careers".to_string()]);
        assert_eq!(s.status("northwind robotics", now()).unwrap().verdict, Verdict::Pass);
        let b = s.status("Bad Co", now()).unwrap();
        assert_eq!(b.verdict, Verdict::Block);
        assert_eq!(b.reasons, vec!["payment_id_ask: asks for payment".to_string()]);
        assert_eq!(s.status("old.example", now()).unwrap().verdict, Verdict::Stale);
        // "Bad Co (Holding)" in a pack title and "Bad Co" in the store are the same company
        assert_eq!(s.status("Bad Co (Holding)", now()).unwrap().verdict, Verdict::Block);
        assert_eq!(s.status("nobody.example", now()).unwrap().verdict, Verdict::Unaudited);
    }

    #[test]
    fn jsonl_evidence_dedups_non_adjacent_and_keeps_order() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("a.jsonl");
        let row = r#"{"company":"Dup Co","domain":"dup.example","verdict":"pass","checks":[{"id":"a","result":"pass","note":"","sources":["https://a.example/1","https://b.example/2"]},{"id":"b","result":"pass","note":"","sources":["https://a.example/1","https://c.example/3","https://b.example/2"]}],"audited_at":"2026-10-27T01:00:00+01:00","audited_by":"t"}"#;
        std::fs::write(&p, format!("{row}\n")).unwrap();
        let e = jsonl(&p).status("dup.example", now()).unwrap().evidence;
        assert_eq!(e, ["https://a.example/1", "https://b.example/2", "https://c.example/3"]);
    }

    #[test]
    fn jsonl_missing_or_garbage_fails_closed() {
        let d = tempfile::tempdir().unwrap();
        assert!(jsonl(&d.path().join("none.jsonl")).status("x", now()).is_err());
        let p = d.path().join("bad.jsonl");
        std::fs::write(&p, "{not json\n").unwrap();
        assert!(jsonl(&p).status("x", now()).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn cli_source_maps_contract_exit_codes_and_fails_closed_otherwise() {
        use std::os::unix::fs::PermissionsExt;
        let d = tempfile::tempdir().unwrap();
        let mk = |name: &str, body: &str| {
            let p = d.path().join(name);
            std::fs::write(&p, format!("#!/bin/sh\n{body}\n")).unwrap();
            std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o755)).unwrap();
            CliSource { bin: p, store: None }
        };
        let flag = mk(
            "f",
            r#"[ "$1 $2 $3" = "apps audit status" ] && [ -z "$5" ] || exit 9; echo '{"verdict":"flag","audited_at":"2026-10-27T01:00:00+01:00"}'; exit 3"#,
        );
        assert_eq!(flag.status("northwind.example", now()).unwrap().verdict, Verdict::Flag);
        let mut with_store = mk(
            "s",
            r#"[ "$1 $2 $3 $4 $5 $6" = "apps audit --store /s/a.jsonl status k" ] || exit 9; echo '{"verdict":"pass","audited_at":"2026-10-27T01:00:00+01:00"}'"#,
        );
        with_store.store = Some("/s/a.jsonl".into());
        assert_eq!(with_store.status("k", now()).unwrap().verdict, Verdict::Pass);
        let block = mk("b", r#"echo '{"verdict":"block","audited_at":"2026-10-27T01:00:00+01:00"}'; exit 4"#);
        assert_eq!(block.status("x", now()).unwrap().verdict, Verdict::Block);
        // exit code and verdict disagree -> refuse
        let liar = mk("l", r#"echo '{"verdict":"pass"}'; exit 4"#);
        assert!(liar.status("x", now()).is_err());
        let crash = mk("c", "echo oops; exit 1");
        assert!(crash.status("x", now()).is_err());
        assert!(CliSource { bin: d.path().join("missing"), store: None }.status("x", now()).is_err());
    }

    #[test]
    fn name_lookup_refuses_ambiguous_names_across_domains() {
        // review #7: a newer pass on one domain must not hide a block on another with the same name
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("a.jsonl");
        std::fs::write(
            &p,
            r#"{"company":"Twin Co","domain":"twin-a.example","verdict":"block","checks":[],"audited_at":"2026-10-26T01:00:00+01:00","audited_by":"t"}
{"company":"Twin Co","domain":"twin-b.example","verdict":"pass","checks":[],"audited_at":"2026-10-27T01:00:00+01:00","audited_by":"t"}
"#,
        )
        .unwrap();
        let e = jsonl(&p).status("Twin Co", now()).unwrap_err();
        assert!(e.contains("ambiguous") && e.contains("Domain:"), "{e}");
        assert_eq!(jsonl(&p).status("twin-a.example", now()).unwrap().verdict, Verdict::Block);
    }

    #[test]
    fn org_binding_ties_domain_to_the_apply_link() {
        let ashby = "https://jobs.ashbyhq.com/northwind/0000";
        org_binding("northwind.example", ashby, None).unwrap();
        // slug differs from the domain name: only the audited apply_url can vouch for it
        let e = org_binding("northwindhq.example", "https://jobs.ashbyhq.com/nw/1", None).unwrap_err();
        assert!(e.contains("does not match"), "{e}");
        org_binding(
            "northwindhq.example",
            "https://jobs.ashbyhq.com/nw/1",
            Some("https://jobs.ashbyhq.com/NW/2/application"),
        )
        .unwrap();
        // a pack claiming a passing company's domain for another company's board is refused
        assert!(org_binding("good.example", "https://jobs.ashbyhq.com/evil/1", None).is_err());
        // own careers site on the company domain
        org_binding("acme.example", "https://careers.acme.example/jobs/1", None).unwrap();
        assert!(org_binding("acme.example", "https://acme.example.evil.test/jobs/1", None).is_err());
    }

    #[test]
    fn resolve_store_order_and_fail_closed() {
        let d = tempfile::tempdir().unwrap();
        let a = d.path().join("a.jsonl");
        std::fs::write(&a, "").unwrap();
        let a_s = a.display().to_string();
        let none = |_: &str| None;
        assert!(resolve_store(None, &none).unwrap_err().contains("no company audit store configured"));
        assert_eq!(resolve_store(Some(a.clone()), &none).unwrap().from, "--audits");
        assert!(resolve_store(Some(d.path().join("x.jsonl")), &none).unwrap_err().contains("missing"));
        let env_a = |k: &str| (k == "KANITHANJ_AUDITS").then(|| a_s.clone());
        let st = resolve_store(None, &env_a).unwrap();
        assert_eq!((st.path, st.from), (std::fs::canonicalize(&a).unwrap(), "$KANITHANJ_AUDITS"));
        let both = |k: &str| Some(if k == "KANITHANJ_AUDITS" { a_s.clone() } else { "/other.jsonl".into() });
        assert!(resolve_store(None, &both).unwrap_err().contains("disagree"));
    }

    #[test]
    fn domain_for_link_uses_the_binding_rule_and_never_guesses() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("a.jsonl");
        std::fs::write(
            &p,
            r#"{"company":"Northwind","domain":"northwind.example","verdict":"pass","checks":[],"audited_at":"2026-10-27T01:00:00+01:00","audited_by":"t"}
{"company":"Contoso","domain":"contosohq.example","apply_url":"https://jobs.ashbyhq.com/contoso/1/application","verdict":"flag","checks":[],"audited_at":"2026-10-27T01:00:00+01:00","audited_by":"t"}
{"company":"Fabrikam","domain":"fabrikam.example","verdict":"pass","checks":[],"audited_at":"2026-10-27T01:00:00+01:00","audited_by":"t"}
{"company":"Fabrikam EU","domain":"fabrikam.example.test","verdict":"pass","checks":[],"audited_at":"2026-10-27T01:00:00+01:00","audited_by":"t"}
"#,
        )
        .unwrap();
        let s = jsonl(&p);
        assert_eq!(s.domain_for_link("https://jobs.ashbyhq.com/northwind/9").unwrap(), "northwind.example");
        assert_eq!(s.domain_for_link("https://jobs.ashbyhq.com/contoso/7").unwrap(), "contosohq.example");
        assert_eq!(s.domain_for_link("https://careers.northwind.example/jobs/1").unwrap(), "northwind.example");
        assert!(s.domain_for_link("https://jobs.ashbyhq.com/tailspin/1").unwrap_err().contains("no audited"));
        assert!(s.domain_for_link("https://jobs.ashbyhq.com/fabrikam/1").unwrap_err().contains("several"));
        assert!(jsonl(&d.path().join("none")).domain_for_link("https://jobs.ashbyhq.com/x/1").is_err());
    }
}
