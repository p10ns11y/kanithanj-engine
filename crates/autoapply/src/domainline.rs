//! One-off pack edit: add a `Domain:` line to PACK.md, derived from the apply link through the
//! audit store (audit::JsonlSource::domain_for_link). Everything else stays byte-for-byte.
//! Idempotent: a pack that already has a Domain: line is left alone.
use crate::audit::{AuditSource, JsonlSource};
use std::path::Path;

#[derive(Debug, serde::Serialize)]
pub struct Outcome {
    pub pack_id: String,
    pub dir: String,
    pub company: String,
    /// "added" | "already" | "unchanged"
    pub status: &'static str,
    pub domain: Option<String>,
    pub verdict: Option<String>,
    pub old_sha256: String,
    pub new_sha256: String,
    pub reason: Option<String>,
}

/// Insert `Domain: <d>` right after the first line that holds the apply link, using that
/// line's own line ending; None if there is no such line or a Domain: line already exists.
pub fn insert_line(md: &str, link_line_contains: &str, domain: &str) -> Option<String> {
    if md.lines().any(|l| l.starts_with("Domain:")) {
        return None;
    }
    let mut pos = 0;
    for seg in md.split_inclusive('\n') {
        if seg.contains(link_line_contains) {
            let end = if seg.ends_with("\r\n") { "\r\n" } else { "\n" };
            let at = pos + seg.len();
            let pre = if seg.ends_with('\n') { "" } else { "\n" };
            return Some(format!("{}{pre}Domain: {domain}{end}{}", &md[..at], &md[at..]));
        }
        pos += seg.len();
    }
    None
}

pub fn apply(
    dir: &Path,
    src: &JsonlSource,
    now: chrono::DateTime<chrono::FixedOffset>,
    write: bool,
    backup: Option<&Path>,
) -> Result<Outcome, String> {
    let p = crate::pack::load(dir)?;
    let mut o = Outcome {
        pack_id: p.id.clone(),
        dir: dir.display().to_string(),
        company: p.company.clone(),
        status: "unchanged",
        domain: p.domain.clone(),
        verdict: None,
        old_sha256: p.sha256.clone(),
        new_sha256: p.sha256.clone(),
        reason: None,
    };
    if let Some(d) = &p.domain {
        o.status = "already";
        o.verdict = src.status(d, now).ok().map(|i| i.verdict.as_str().to_string());
        return Ok(o);
    }
    let domain = match src.domain_for_link(&p.link) {
        Ok(d) => d,
        Err(e) => {
            o.reason = Some(e);
            return Ok(o);
        }
    };
    // verify through the same lookup the gate uses
    let info = src.status(&domain, now)?;
    if matches!(info.verdict, crate::audit::Verdict::Unaudited) {
        o.reason = Some(format!("{domain}: audit lookup says unaudited"));
        return Ok(o);
    }
    let md_path = dir.join("PACK.md");
    let md = std::fs::read_to_string(&md_path).map_err(|e| format!("{}: {e}", md_path.display()))?;
    let raw = p.apply_url.clone().unwrap_or_else(|| p.link.clone());
    let Some(new_md) = insert_line(&md, &raw, &domain) else {
        o.reason = Some("apply link line not found in PACK.md".into());
        return Ok(o);
    };
    o.status = "added";
    o.domain = Some(domain);
    o.verdict = Some(info.verdict.as_str().to_string());
    if write {
        if let Some(b) = backup {
            let abs = std::fs::canonicalize(&md_path).map_err(|e| e.to_string())?;
            let to = b.join(abs.strip_prefix("/").unwrap_or(&abs));
            std::fs::create_dir_all(to.parent().unwrap()).map_err(|e| e.to_string())?;
            if !to.exists() {
                std::fs::copy(&md_path, &to).map_err(|e| format!("backup {}: {e}", to.display()))?;
            }
        }
        // keep the file's permissions: rewrite in place
        std::fs::write(&md_path, &new_md).map_err(|e| format!("{}: {e}", md_path.display()))?;
        let q = crate::pack::load(dir)?;
        if q.domain.as_deref() != o.domain.as_deref() {
            std::fs::write(&md_path, &md).map_err(|e| e.to_string())?;
            return Err(format!("{}: Domain: line not picked up by the loader; restored", md_path.display()));
        }
        o.new_sha256 = q.sha256;
    }
    Ok(o)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn now() -> chrono::DateTime<chrono::FixedOffset> {
        chrono::DateTime::parse_from_rfc3339("2026-10-27T10:00:00+01:00").unwrap()
    }

    #[test]
    fn insert_after_link_line_keeps_every_other_byte() {
        let md = "# Acme - Eng\r\nApply: https://jobs.ashbyhq.com/acme/1/application\r\nLocation: X\r\n\r\nbody  \n";
        let out = insert_line(md, "https://jobs.ashbyhq.com/acme/1/application", "acme.example").unwrap();
        assert_eq!(out, md.replacen("application\r\n", "application\r\nDomain: acme.example\r\n", 1));
        assert!(insert_line(&out, "https://jobs.ashbyhq.com/acme/1/application", "acme.example").is_none());
    }

    #[test]
    fn apply_adds_backs_up_is_idempotent_and_skips_unaudited() {
        let d = tempfile::tempdir().unwrap();
        let store = d.path().join("a.jsonl");
        std::fs::write(&store, r#"{"company":"Acme","domain":"acme.example","verdict":"flag","checks":[],"audited_at":"2026-10-27T01:00:00+01:00","audited_by":"t"}
"#).unwrap();
        let src = crate::audit::jsonl(&store);
        let acme = crate::pack::tests::fixture_pack(&d.path().join("packs"), "acme", "Acme");
        let ghost = crate::pack::tests::fixture_pack(&d.path().join("packs"), "ghost", "Ghost");
        let before = std::fs::read(acme.join("PACK.md")).unwrap();
        let backup = d.path().join("bk");
        // dry run writes nothing
        let o = apply(&acme, &src, now(), false, Some(&backup)).unwrap();
        assert_eq!((o.status, o.domain.as_deref()), ("added", Some("acme.example")));
        assert_eq!(std::fs::read(acme.join("PACK.md")).unwrap(), before);
        assert!(!backup.exists());
        let o = apply(&acme, &src, now(), true, Some(&backup)).unwrap();
        assert_eq!((o.status, o.verdict.as_deref()), ("added", Some("flag")));
        assert_ne!(o.old_sha256, o.new_sha256);
        let bk = backup.join(acme.join("PACK.md").strip_prefix("/").unwrap());
        assert_eq!(std::fs::read(bk).unwrap(), before, "backup keeps the original bytes at the same path");
        assert_eq!(crate::pack::load(&acme).unwrap().domain.as_deref(), Some("acme.example"));
        let again = apply(&acme, &src, now(), true, Some(&backup)).unwrap();
        assert_eq!(again.status, "already");
        assert_eq!(again.old_sha256, again.new_sha256);
        let g = apply(&ghost, &src, now(), true, Some(&backup)).unwrap();
        assert_eq!(g.status, "unchanged");
        assert!(g.reason.unwrap().contains("no audited domain"));
        assert_eq!(g.old_sha256, g.new_sha256);
    }
}
