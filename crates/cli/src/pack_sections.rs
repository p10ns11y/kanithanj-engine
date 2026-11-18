//! Prepared pack sections: CV release, fit score, form fields. Pure renders; `cmd_pack` does the reads.
use serde_json::Value;
use std::fmt::Write;
use std::path::Path;

/// Latest released CV under `<home>/cv/releases/v<N>/` (highest N with a manifest naming cv.pdf).
pub struct CvRef {
    pub version: String,
    pub sha256: String,
}

pub fn latest_cv_release(home: &Path) -> Option<CvRef> {
    let dirs = std::fs::read_dir(home.join("cv/releases")).ok()?;
    dirs.filter_map(Result::ok)
        .filter_map(|e| {
            let name = e.file_name().to_str()?.to_string();
            let n: u64 = name.strip_prefix('v')?.parse().ok()?;
            let m: Value = serde_json::from_slice(&std::fs::read(e.path().join("manifest.json")).ok()?).ok()?;
            let sha = m["files"]["cv.pdf"].as_str()?.to_string();
            Some((n, CvRef { version: name, sha256: sha }))
        })
        .max_by_key(|(n, _)| *n)
        .map(|(_, c)| c)
}

pub fn cv_section(cv: Option<&CvRef>) -> String {
    match cv {
        Some(c) => format!(
            "## CV\n\n- Release: {v} (cv/releases/{v}/cv.pdf)\n- sha256: {s}\n- Check: `kanithanj cv pack-check`\n",
            v = c.version,
            s = c.sha256
        ),
        None => "## CV\n\n- Unknown: no released CV under cv/releases. Run `kanithanj cv release --out <home>/cv/releases`.\n".into(),
    }
}

/// A known score, with rank when the posting is in ranked.json.
pub fn fit_known(score: f64, kind: &str, rank: Option<(usize, usize)>) -> (String, Value) {
    let text = match rank {
        Some((i, n)) => format!("## Fit score\n\n- Known: {score} ({kind}), rank {} of {n}\n", i + 1),
        None => format!("## Fit score\n\n- Known: {score} ({kind})\n"),
    };
    (text, serde_json::json!({"known": true, "score": score, "kind": kind}))
}

/// An explicit unknown (never a guessed number).
pub fn fit_unknown(why: &str) -> (String, Value) {
    (format!("## Fit score\n\n- Unknown: {why}\n"), serde_json::json!({"known": false}))
}

/// `ranked` row for the posting (from ranked.json), if any.
pub fn fit_section(row: Option<(usize, usize, &Value)>) -> (String, Value) {
    match row.and_then(|(i, n, r)| r["score"].as_f64().map(|s| (i, n, s, r))) {
        Some((i, n, s, r)) => {
            let kind = r["score_kind"].as_str().unwrap_or("unknown");
            fit_known(s, kind, Some((i, n)))
        }
        None => fit_unknown("no scores file or score for this posting"),
    }
}

/// LinkedIn and any http URL in an answer are written as https.
pub fn https_url(value: &str) -> String {
    let s = value.trim();
    let lower = s.to_ascii_lowercase();
    let rest = lower.strip_prefix("https://").or_else(|| lower.strip_prefix("http://")).unwrap_or(&lower);
    let rest = rest.strip_prefix("www.").unwrap_or(rest);
    if let Some(path) = rest.strip_prefix("linkedin.com/") {
        let path = &s[s.len() - path.len()..];
        return format!("https://www.linkedin.com/{path}");
    }
    if s.to_ascii_lowercase().starts_with("http://") {
        return format!("https://{}", &s["http://".len()..]);
    }
    s.to_string()
}

/// `form` = captured `forms/<posting_id>.json`: {source, fetched_at, fields:[{label,type,required}]}.
pub fn form_section(posting_id: &str, form: Option<&Value>) -> (String, usize) {
    let fields = form.and_then(|f| f["fields"].as_array());
    let Some((f, fields)) = form.zip(fields) else {
        return (format!("## Form fields to fill\n\n- Unknown: no form capture at forms/{posting_id}.json\n"), 0);
    };
    let mut s = format!(
        "## Form fields to fill\n\nRead-only, from {} at {}. Nothing is filled for you.\n\n",
        f["source"].as_str().unwrap_or("unknown source"),
        f["fetched_at"].as_str().unwrap_or("unknown time")
    );
    for x in fields {
        let req = if x["required"].as_bool() == Some(true) { "required" } else { "optional" };
        let shown = x["value"].as_str().map(https_url);
        let answer = shown.as_deref().map(|v| format!(": {v}")).unwrap_or_default();
        let _ = writeln!(
            s,
            "- [ ] {} ({}, {req}){answer}",
            x["label"].as_str().unwrap_or("?"),
            x["type"].as_str().unwrap_or("?")
        );
    }
    (s, fields.len())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_answer_url_is_printed_as_https() {
        let form = serde_json::json!({"source":"ashby","fetched_at":"2026-11-18","fields":[
            {"label":"LinkedIn","type":"url","required":false,"value":"http://linkedin.com/in/alex-sample"},
            {"label":"Site","type":"url","required":false,"value":"http://jobs.example.test/a"},
            {"label":"Name","type":"String","required":true,"value":"Alex Sample"}
        ]});
        let (text, n) = form_section("northwind", Some(&form));
        assert_eq!(n, 3);
        assert!(text.contains("https://www.linkedin.com/in/alex-sample"), "{text}");
        assert!(text.contains("https://jobs.example.test/a"), "{text}");
        assert!(text.contains("Alex Sample"), "{text}");
        assert!(!text.contains("http://"), "{text}");
    }
}
