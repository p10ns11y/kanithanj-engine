//! Read-side of the Ensembly application ledger (JSONL, later row per link wins) and the
//! append hook that shells out to `ensembly apps append`. Ensembly stays the SoT.
use crate::rails::Sent;
use serde::Deserialize;
use std::path::Path;

#[derive(Debug, Clone, Deserialize)]
pub struct Row {
    pub company: String,
    pub role: String,
    pub link: String,
    #[serde(default)]
    pub apply_url: Option<String>,
    pub status: String,
    #[serde(default)]
    pub submit_time: Option<String>,
    pub cv_version: String,
    #[serde(default)]
    pub run_id: Option<String>,
}

/// Markdown tracker. Run is the last column so existing Status and Submitted-at indexes stay put.
/// A row with no run id prints `-`.
pub fn tracker_table(rows: &[Row]) -> String {
    let mut s = String::from(
        "| Company | Role | Apply URL | Posted | Lane | Status | Submitted at | Linear | Trello | Pack | Run |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |\n",
    );
    for r in rows {
        let link = r.apply_url.as_deref().unwrap_or(&r.link);
        let at = r.submit_time.as_deref().unwrap_or("-");
        let run = r.run_id.as_deref().filter(|s| !s.is_empty()).unwrap_or("-");
        s.push_str(&format!(
            "| {} | {} | {} | - | - | {} | {} | - | - | - | {} |\n",
            r.company, r.role, link, r.status, at, run
        ));
    }
    s
}

/// Query keys that name a job. Tracking keys and any other key are dropped.
/// Kept keys are lowercased and sorted.
const JOB_QUERY_KEYS: &[&str] =
    &["ashby_jid", "career_job_req_id", "gh_jid", "jid", "job_id", "jobid", "req", "reqid", "requisitionid"];

/// Canonical key: keep job query keys, drop tracking and fragment, trailing slash
/// and an Ashby-style `/application` suffix.
pub fn link_key(link: &str) -> String {
    let s = link.trim();
    let s = s.split('#').next().unwrap_or("");
    let (path_part, query) = match s.split_once('?') {
        Some((path, query)) => (path, query),
        None => (s, ""),
    };
    let mut path = path_part.trim_end_matches('/').to_string();
    if let Some(stripped) = path.strip_suffix("/application") {
        path = stripped.trim_end_matches('/').to_string();
    }
    let mut kept: Vec<(String, String)> = Vec::new();
    for pair in query.split('&') {
        let Some((raw_key, value)) = pair.split_once('=') else {
            continue;
        };
        let key = raw_key.to_ascii_lowercase();
        if value.is_empty() || !JOB_QUERY_KEYS.iter().any(|known| *known == key) {
            continue;
        }
        if kept.iter().any(|(seen, _)| seen == &key) {
            continue;
        }
        kept.push((key, value.to_string()));
    }
    kept.sort();
    if kept.is_empty() {
        path
    } else {
        let q = kept.iter().map(|(k, v)| format!("{k}={v}")).collect::<Vec<_>>().join("&");
        format!("{path}?{q}")
    }
}

pub fn parse(text: &str) -> Result<Vec<Row>, String> {
    let mut out = Vec::new();
    for (i, line) in text.lines().enumerate() {
        if line.trim().is_empty() {
            continue;
        }
        out.push(serde_json::from_str(line).map_err(|e| format!("ledger line {}: {e}", i + 1))?);
    }
    Ok(out)
}

pub fn read(path: &Path) -> Result<Vec<Row>, String> {
    let text = std::fs::read_to_string(path).map_err(|e| format!("read ledger {}: {e}", path.display()))?;
    parse(&text)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Admit {
    New,
    /// A prepared pack already exists for this link. The new one replaces it.
    Supersede,
}

/// One live pack per apply link. A second prepared pack supersedes the first.
/// A link that already left `prepared` (submitted, interview, rejected) is refused.
pub fn admit_pack(rows: &[Row], link: &str) -> Result<Admit, String> {
    let k = link_key(link);
    let same: Vec<&Row> = rows.iter().filter(|r| link_key(&r.link) == k).collect();
    if let Some(r) = same.iter().rev().find(|r| r.status != "prepared") {
        return Err(format!("duplicate: {k} already has status {}", r.status));
    }
    if same.iter().any(|r| r.status == "prepared") {
        Ok(Admit::Supersede)
    } else {
        Ok(Admit::New)
    }
}

/// Tracker rows: at most one prepared pack per link (the later one). A non-prepared
/// row drops any prepared pack for that link, so a sent application is not paired
/// with a second live pack.
pub fn one_live(rows: &[Row]) -> Vec<Row> {
    let mut out: Vec<Row> = Vec::new();
    for r in rows {
        let k = link_key(&r.link);
        if r.status != "prepared" {
            out.retain(|o| !(link_key(&o.link) == k && o.status == "prepared"));
            out.push(r.clone());
            continue;
        }
        if out.iter().any(|o| link_key(&o.link) == k && o.status != "prepared") {
            continue;
        }
        if let Some(i) = out.iter().position(|o| link_key(&o.link) == k && o.status == "prepared") {
            out[i] = r.clone();
        } else {
            out.push(r.clone());
        }
    }
    out
}

/// Latest row per canonical link.
pub fn current(rows: &[Row]) -> Vec<Row> {
    let mut out: Vec<Row> = Vec::new();
    for r in rows {
        let k = link_key(&r.link);
        match out.iter_mut().find(|o| link_key(&o.link) == k) {
            Some(o) => *o = r.clone(),
            None => out.push(r.clone()),
        }
    }
    out
}

/// Refuse when the posting already has any non-`prepared` row (submitted, interview, rejected, ...).
pub fn check_not_duplicate(rows: &[Row], link: &str) -> Result<(), String> {
    let k = link_key(link);
    match rows.iter().rev().find(|r| link_key(&r.link) == k && r.status != "prepared") {
        Some(r) => Err(format!("duplicate: {} already has status {} in the ledger", k, r.status)),
        None => Ok(()),
    }
}

/// Submission history for the rails (rows that carry a submit_time).
pub fn sent_history(rows: &[Row]) -> Vec<Sent> {
    current(rows)
        .into_iter()
        .filter_map(|r| {
            let at = chrono::DateTime::parse_from_rfc3339(r.submit_time.as_deref()?).ok()?;
            Some(Sent { company: r.company, at })
        })
        .collect()
}

pub struct AppendRow<'a> {
    pub company: &'a str,
    pub role: &'a str,
    pub link: &'a str,
    pub apply_url: Option<&'a str>,
    pub submit_time: &'a str,
    pub cv_version: &'a str,
    pub run_id: Option<&'a str>,
}

/// Append a `submitted` row via `<ensembly_bin> apps --ledger <ledger> append ...`.
pub fn append_submitted(ensembly_bin: &Path, ledger: &Path, r: &AppendRow) -> Result<String, String> {
    let link = link_key(r.link);
    let mut cmd = std::process::Command::new(ensembly_bin);
    cmd.arg("apps").arg("--ledger").arg(ledger).arg("append");
    cmd.args(["--company", r.company, "--role", r.role, "--link", &link, "--status", "submitted"]);
    cmd.args(["--submit-time", r.submit_time, "--cv-version", r.cv_version]);
    if let Some(u) = r.apply_url {
        cmd.args(["--apply-url", u]);
    }
    if let Some(id) = r.run_id.filter(|s| !s.is_empty()) {
        cmd.args(["--run-id", id]);
    }
    let out = cmd.output().map_err(|e| format!("run {}: {e}", ensembly_bin.display()))?;
    let stdout = String::from_utf8_lossy(&out.stdout).to_string();
    if !out.status.success() {
        return Err(format!("ensembly append failed: {}", String::from_utf8_lossy(&out.stderr).trim()));
    }
    Ok(stdout)
}

#[cfg(test)]
mod tests {
    use super::*;

    const L: &str = r#"{"company":"Acme","role":"Eng","link":"https://jobs.example.test/acme/1","status":"prepared","submit_time":null,"cv_version":"v1"}
{"company":"Acme","role":"Eng","link":"https://jobs.example.test/acme/1","status":"submitted","submit_time":"2026-10-26T19:00:00+01:00","cv_version":"v1"}
{"company":"Beta","role":"PE","link":"https://jobs.example.test/beta/2","status":"prepared","submit_time":null,"cv_version":"v1"}
{"company":"Gamma","role":"FDE","link":"https://jobs.example.test/gamma/3","status":"rejected","submit_time":"2026-10-20T10:00:00+02:00","cv_version":"legacy-unknown"}
"#;

    #[test]
    fn link_key_strips_application_suffix_slash_and_query() {
        assert_eq!(link_key("https://jobs.ashbyhq.com/x/abc/application"), "https://jobs.ashbyhq.com/x/abc");
        assert_eq!(link_key("https://jobs.ashbyhq.com/x/abc/application/?utm=1#top"), "https://jobs.ashbyhq.com/x/abc");
        assert_eq!(link_key("https://jobs.ashbyhq.com/x/abc/"), "https://jobs.ashbyhq.com/x/abc");
        assert_eq!(
            link_key("https://careers.example.test/jobs?utm_source=board&gh_jid=111&gh_src=list"),
            "https://careers.example.test/jobs?gh_jid=111"
        );
        assert_ne!(
            link_key("https://careers.example.test/jobs?gh_jid=111"),
            link_key("https://careers.example.test/jobs?gh_jid=222")
        );
    }

    #[test]
    fn later_row_supersedes() {
        let rows = parse(L).unwrap();
        assert_eq!(rows.len(), 4);
        let cur = current(&rows);
        assert_eq!(cur.len(), 3);
        assert_eq!(cur.iter().find(|r| r.company == "Acme").unwrap().status, "submitted");
    }

    #[test]
    fn a_second_prepared_pack_supersedes_and_a_sent_link_is_refused() {
        let rows = parse(L).unwrap();
        assert_eq!(admit_pack(&rows, "https://jobs.example.test/beta/2/application").unwrap(), Admit::Supersede);
        assert_eq!(admit_pack(&rows, "https://jobs.example.test/new/9").unwrap(), Admit::New);
        let e = admit_pack(&rows, "https://jobs.example.test/acme/1").unwrap_err();
        assert!(e.contains("duplicate") && e.contains("submitted"), "{e}");
        let two = parse(
            r#"{"company":"Acme","role":"First","link":"https://jobs.example.test/acme/1","status":"prepared","submit_time":null,"cv_version":"v1"}
{"company":"Acme","role":"Second","link":"https://jobs.example.test/acme/1/application","status":"prepared","submit_time":null,"cv_version":"v1"}
{"company":"Beta","role":"PE","link":"https://jobs.example.test/beta/2","status":"prepared","submit_time":null,"cv_version":"v1"}
{"company":"Acme","role":"First","link":"https://jobs.example.test/acme/1","status":"submitted","submit_time":"2026-10-26T19:00:00+01:00","cv_version":"v1"}
"#,
        )
        .unwrap();
        let live = one_live(&two);
        let acme: Vec<_> = live.iter().filter(|r| r.company == "Acme").collect();
        assert_eq!(acme.len(), 1, "{:?}", acme.iter().map(|r| r.status.as_str()).collect::<Vec<_>>());
        assert_eq!(acme[0].status, "submitted");
        let only_prepared = one_live(&two[..2]);
        assert_eq!(only_prepared.len(), 1);
        assert_eq!(only_prepared[0].role, "Second");
    }

    #[test]
    fn duplicate_refused_even_via_apply_url_but_prepared_allowed() {
        let rows = parse(L).unwrap();
        let e = check_not_duplicate(&rows, "https://jobs.example.test/acme/1/application").unwrap_err();
        assert!(e.contains("submitted"), "{e}");
        assert!(check_not_duplicate(&rows, "https://jobs.example.test/gamma/3").unwrap_err().contains("rejected"));
        assert!(check_not_duplicate(&rows, "https://jobs.example.test/beta/2").is_ok());
        assert!(check_not_duplicate(&rows, "https://jobs.example.test/new/9").is_ok());
    }

    #[test]
    fn bad_line_is_an_error_with_line_number() {
        let e = parse("{\"company\":1}\n").unwrap_err();
        assert!(e.contains("line 1"), "{e}");
    }

    #[test]
    fn history_only_rows_with_submit_time() {
        let h = sent_history(&parse(L).unwrap());
        assert_eq!(h.len(), 2);
        assert!(h.iter().any(|s| s.company == "Gamma"));
    }

    #[cfg(unix)]
    #[test]
    fn append_shells_out_with_exact_args_to_stub() {
        use std::os::unix::fs::PermissionsExt;
        let d = tempfile::tempdir().unwrap();
        let stub = d.path().join("ensembly");
        let log = d.path().join("args.txt");
        std::fs::write(&stub, format!("#!/bin/sh\nprintf '%s\\n' \"$@\" > {}\necho appended\n", log.display()))
            .unwrap();
        std::fs::set_permissions(&stub, std::fs::Permissions::from_mode(0o755)).unwrap();
        let ledger = d.path().join("ledger.jsonl");
        let out = append_submitted(
            &stub,
            &ledger,
            &AppendRow {
                company: "Acme",
                role: "Eng",
                link: "https://jobs.example.test/acme/1/application",
                apply_url: Some("https://jobs.example.test/acme/1/application"),
                submit_time: "2026-10-27T10:00:00+01:00",
                cv_version: "v1",
                run_id: None,
            },
        )
        .unwrap();
        assert!(out.contains("appended"));
        let args = std::fs::read_to_string(&log).unwrap();
        let want = format!(
            "apps\n--ledger\n{}\nappend\n--company\nAcme\n--role\nEng\n--link\nhttps://jobs.example.test/acme/1\n--status\nsubmitted\n--submit-time\n2026-10-27T10:00:00+01:00\n--cv-version\nv1\n--apply-url\nhttps://jobs.example.test/acme/1/application\n",
            ledger.display()
        );
        assert_eq!(args, want);
        append_submitted(
            &stub,
            &ledger,
            &AppendRow {
                company: "Acme",
                role: "Eng",
                link: "https://jobs.example.test/acme/1",
                apply_url: None,
                submit_time: "2026-10-27T10:00:00+01:00",
                cv_version: "v1",
                run_id: Some("run-acme"),
            },
        )
        .unwrap();
        let args = std::fs::read_to_string(&log).unwrap();
        assert!(args.contains("--run-id\nrun-acme\n"), "{args}");
    }

    #[test]
    fn tracker_table_adds_a_run_column_and_old_rows_still_parse() {
        let rows = parse(L).unwrap();
        assert!(rows.iter().all(|r| r.run_id.is_none()));
        let with = parse(
            r#"{"company":"Acme","role":"Eng","link":"https://jobs.example.test/acme/1","status":"prepared","cv_version":"v1","run_id":"run-acme"}"#,
        )
        .unwrap();
        assert_eq!(with[0].run_id.as_deref(), Some("run-acme"));
        let table = tracker_table(&with);
        assert!(table.starts_with(
            "| Company | Role | Apply URL | Posted | Lane | Status | Submitted at | Linear | Trello | Pack | Run |\n"
        ));
        assert!(
            table.contains(
                "| Acme | Eng | https://jobs.example.test/acme/1 | - | - | prepared | - | - | - | - | run-acme |\n"
            ),
            "{table}"
        );
        let blank = tracker_table(&rows[..1]);
        assert!(blank.ends_with("| - |\n"), "{blank}");
    }
}
