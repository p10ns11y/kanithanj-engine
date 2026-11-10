//! Resolve public profile and claims under the tracker home, then compute a text_fit score.
use kanithanj_core::select::text_fit::{self, default_weights, scores_file_entry, TextFit};
use kanithanj_core::sweep::Posting;
use serde_json::Value;
use std::path::{Path, PathBuf};

fn first_file(cands: &[PathBuf]) -> Option<PathBuf> {
    cands.iter().find(|p| p.is_file()).cloned()
}

/// Public skill graph: `$KANITHANJ_PROFILE_PUBLIC`, `$KANITHANJ_SELECT_CONFIG/profile.public.jsonl`, or under home.
pub fn profile_path(home: &Path) -> Option<PathBuf> {
    let mut c = vec![];
    if let Ok(p) = std::env::var("KANITHANJ_PROFILE_PUBLIC") {
        c.push(PathBuf::from(p));
    }
    if let Ok(d) = std::env::var("KANITHANJ_SELECT_CONFIG") {
        c.push(PathBuf::from(d).join("profile.public.jsonl"));
    }
    c.push(home.join("profile.public.jsonl"));
    c.push(home.join("select/profile.public.jsonl"));
    first_file(&c)
}

/// Claims used for fit: files under the tracker home only (not `$KANITHANJ_CV_CLAIMS`, which is the CV-render env).
pub fn claims_path(home: &Path) -> Option<PathBuf> {
    first_file(&[
        home.join("cv/cv-claims.md"),
        home.join("cv/CLAIMS.md"),
        home.join("cv-claims.md"),
        home.join("CLAIMS.md"),
    ])
}

pub fn weights(home: &Path) -> Result<Value, String> {
    let mut c = vec![];
    if let Ok(d) = std::env::var("KANITHANJ_SELECT_CONFIG") {
        c.push(PathBuf::from(d).join("weights.json"));
    }
    c.push(home.join("select/weights.json"));
    if let Some(p) = first_file(&c) {
        let raw = std::fs::read_to_string(&p).map_err(|e| format!("{}: {e}", p.display()))?;
        return serde_json::from_str(&raw).map_err(|e| format!("{}: {e}", p.display()));
    }
    Ok(default_weights())
}

pub fn compute_for_posting(home: &Path, p: &Posting) -> Result<TextFit, String> {
    let profile = match profile_path(home) {
        Some(path) => Some(std::fs::read_to_string(&path).map_err(|e| format!("{}: {e}", path.display()))?),
        None => None,
    };
    let claims = match claims_path(home) {
        Some(path) => Some(std::fs::read_to_string(&path).map_err(|e| format!("{}: {e}", path.display()))?),
        None => None,
    };
    let w = weights(home)?;
    text_fit::compute(&p.title, p.description.as_deref(), profile.as_deref(), claims.as_deref(), &w)
}

pub fn generated_doc(posting_id: &str, fit: &TextFit) -> Value {
    scores_file_entry(posting_id, fit)
}
