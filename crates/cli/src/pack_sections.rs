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

/// Ashby posting API (`applicationForm`) -> the form file `pack` reads.
pub fn capture_ashby(def: &Value, fetched_at: &str) -> Option<Value> {
    let root = def.pointer("/data/jobPosting/applicationForm").or_else(|| def.get("applicationForm"))?;
    let mut fields = vec![];
    for section in root["sections"].as_array().into_iter().flatten() {
        for entry in section["fieldEntries"].as_array().into_iter().flatten() {
            let f = &entry["field"];
            let label = f["title"].as_str().unwrap_or("").trim();
            if label.is_empty() {
                continue;
            }
            let options: Vec<&str> = f["selectableValues"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|v| v["label"].as_str().or_else(|| v["value"].as_str()))
                .collect();
            fields.push(serde_json::json!({
                "label": label,
                "type": f["type"].as_str().unwrap_or("String"),
                "required": entry["isRequired"].as_bool().unwrap_or(false),
                "options": options,
            }));
        }
    }
    if fields.is_empty() {
        return None;
    }
    Some(serde_json::json!({"source": "ashby", "fetched_at": fetched_at, "fields": fields}))
}

/// `form` = captured `forms/<posting_id>.json`: {source, fetched_at, fields:[{label,type,required}]},
/// or the Ashby posting API form definition.
pub fn form_section(posting_id: &str, form: Option<&Value>) -> (String, usize) {
    let captured = form
        .filter(|f| f.get("fields").is_none())
        .and_then(|f| capture_ashby(f, f["fetched_at"].as_str().unwrap_or("unknown time")));
    let form = captured.as_ref().or(form);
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
        let _ =
            writeln!(s, "- [ ] {} ({}, {req})", x["label"].as_str().unwrap_or("?"), x["type"].as_str().unwrap_or("?"));
    }
    (s, fields.len())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_ashby_api_form_is_the_file_pack_reads() {
        let api = serde_json::json!({
            "data": {"jobPosting": {"applicationForm": {"sections": [{"fieldEntries": [
                {"isRequired": true, "field": {"type": "ValueSelect", "title": "Authorized to work here?", "selectableValues": [{"label": "Yes"}, {"label": "No"}]}},
                {"isRequired": false, "field": {"type": "MultiValueSelect", "title": "Languages", "selectableValues": [{"label": "Rust"}, {"label": "Go"}]}},
                {"isRequired": true, "field": {"type": "String", "title": "Preferred name"}}
            ]}]}}}
        });
        let (text, n) = form_section("northwind", Some(&api));
        assert_eq!(n, 3, "{text}");
        assert!(!text.contains("no form capture"), "{text}");
        assert!(
            text.contains("Preferred name") && text.contains("ValueSelect") && text.contains("MultiValueSelect"),
            "{text}"
        );
        let file = capture_ashby(&api, "2026-11-18T12:00:00+00:00").unwrap();
        assert_eq!(file["source"], "ashby");
        assert_eq!(file["fields"][0]["options"], serde_json::json!(["Yes", "No"]));
    }
}
