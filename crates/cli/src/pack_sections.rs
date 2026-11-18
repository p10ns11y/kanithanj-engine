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

fn single_line(ty: &str) -> bool {
    let t: String = ty.to_ascii_lowercase().chars().filter(|c| c.is_ascii_alphanumeric()).collect();
    matches!(t.as_str(), "string" | "text" | "shorttext" | "singleline" | "url" | "email")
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
        let ty = x["type"].as_str().unwrap_or("?");
        let value = x["value"].as_str().unwrap_or("");
        let shown = if value.is_empty() { String::new() } else { format!(": {value}") };
        let flag = if single_line(ty) && (value.contains('\n') || value.chars().count() > 80) {
            " — long text on a single-line field"
        } else {
            ""
        };
        let _ = writeln!(s, "- [ ] {} ({ty}, {req}){shown}{flag}", x["label"].as_str().unwrap_or("?"));
    }
    (s, fields.len())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_long_answer_on_a_single_line_field_is_flagged() {
        let long = "a".repeat(81);
        let form = serde_json::json!({"source":"ashby","fetched_at":"2026-11-18","fields":[
            {"label":"Why this role","type":"String","required":true,"value": long},
            {"label":"Note","type":"text","required":false,"value":"one line\nand another"},
            {"label":"Essay","type":"LongText","required":true,"value": long},
            {"label":"Name","type":"String","required":true,"value":"Alex Sample"}
        ]});
        let (text, n) = form_section("northwind", Some(&form));
        assert_eq!(n, 4, "{text}");
        assert!(text.contains("Why this role") && text.contains("long text on a single-line field"), "{text}");
        assert!(text.matches("long text on a single-line field").count() == 2, "{text}");
        assert!(text.contains("Alex Sample"), "{text}");
    }
}
