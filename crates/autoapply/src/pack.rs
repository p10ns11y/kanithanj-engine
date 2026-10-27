//! Apply pack = one folder with PACK.md (+ CV PDF, optional answers.json). Parsed read-only.
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, serde::Serialize)]
pub struct Pack {
    pub id: String,
    pub dir: PathBuf,
    pub company: String,
    pub role: String,
    /// Canonical posting link (form suffix dropped).
    pub link: String,
    pub apply_url: Option<String>,
    pub location: Option<String>,
    pub cv_version: String,
    pub relevance: Option<String>,
    pub excerpt: String,
    pub needs: Option<String>,
    pub sha256: String,
    /// Company domain from a `Domain:` line, if the pack has one.
    pub domain: Option<String>,
}

impl Pack {
    /// Key for the company audit store: canonical domain when known, else the company name.
    pub fn audit_key(&self) -> String {
        self.domain.clone().unwrap_or_else(|| self.company.clone())
    }
}

/// Replace any run of >= 8 digits (allowing spaces, dashes, dots, parens, leading +) with a marker.
pub fn scrub_phones(s: &str) -> String {
    let chars: Vec<char> = s.chars().collect();
    let mut out = String::new();
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        if c.is_ascii_digit() || c == '+' || c == '(' {
            let mut j = i;
            let mut digits = 0;
            let mut last_digit = i;
            while j < chars.len() && (chars[j].is_ascii_digit() || " -.()+".contains(chars[j])) {
                if chars[j].is_ascii_digit() {
                    digits += 1;
                    last_digit = j;
                }
                j += 1;
            }
            // a date like 2026-10-27 has exactly 8 digits with two dashes; keep it
            let run: String = chars[i..=last_digit].iter().collect();
            let is_date = run.len() == 10 && run.as_bytes()[4] == b'-' && run.as_bytes()[7] == b'-';
            if digits >= 8 && !is_date {
                out.push_str("[phone removed]");
                i = last_digit + 1;
                continue;
            }
            out.extend(&chars[i..j.max(i + 1)]);
            i = j.max(i + 1);
            continue;
        }
        out.push(c);
        i += 1;
    }
    out
}

/// sha256 over every regular file in the pack dir (sorted relative path + NUL + bytes + NUL).
/// Version tag on every pack hash; a manifest hash without it is from an older scheme.
pub const HASH_SCHEME: &str = "v2:";

pub fn hash_dir(dir: &Path) -> Result<String, String> {
    // No symlinks at all: one could point out of the pack or loop, and either way the
    // approved bytes would not be the pack's own.
    fn walk(base: &Path, d: &Path, out: &mut Vec<PathBuf>) -> Result<(), String> {
        for e in std::fs::read_dir(d).map_err(|e| format!("{}: {e}", d.display()))? {
            let p = e.map_err(|e| e.to_string())?.path();
            let ft = std::fs::symlink_metadata(&p).map_err(|e| format!("{}: {e}", p.display()))?.file_type();
            if ft.is_symlink() {
                return Err(format!("pack {}: {} is a symlink: refuse", base.display(), p.display()));
            } else if ft.is_dir() {
                walk(base, &p, out)?;
            } else if ft.is_file() {
                out.push(p.strip_prefix(base).map_err(|e| e.to_string())?.to_path_buf());
            } else {
                return Err(format!("pack {}: {} is not a plain file", base.display(), p.display()));
            }
        }
        Ok(())
    }
    let md = std::fs::symlink_metadata(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    if md.file_type().is_symlink() {
        return Err(format!("pack {} is a symlink: refuse", dir.display()));
    }
    let mut files = Vec::new();
    walk(dir, dir, &mut files)?;
    files.sort();
    let mut h = Sha256::new();
    h.update(b"kanithanj-pack-hash v2\0");
    h.update((files.len() as u64).to_be_bytes());
    for f in files {
        let name = f.to_string_lossy().into_owned().into_bytes();
        let body = std::fs::read(dir.join(&f)).map_err(|e| e.to_string())?;
        h.update((name.len() as u64).to_be_bytes());
        h.update(&name);
        h.update((body.len() as u64).to_be_bytes());
        h.update(&body);
    }
    Ok(format!("{HASH_SCHEME}{}", hex::encode(h.finalize())))
}

fn section(md: &str, heading: &str) -> Option<String> {
    let mut on = false;
    let mut out = Vec::new();
    for l in md.lines() {
        if let Some(h) = l.strip_prefix("## ") {
            if on {
                break;
            }
            on = h.trim().to_lowercase().starts_with(heading);
            continue;
        }
        if on {
            out.push(l);
        }
    }
    let t = out.join("\n").trim().to_string();
    (!t.is_empty()).then_some(t)
}

fn shorten(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        return s.to_string();
    }
    let cut: String = s.chars().take(max).collect();
    let cut = cut.rsplit_once(' ').map(|(a, _)| a).unwrap_or(&cut);
    format!("{}…", cut.trim_end_matches([',', ';', '.']))
}

pub fn load(dir: &Path) -> Result<Pack, String> {
    let md_path = dir.join("PACK.md");
    let md = std::fs::read_to_string(&md_path).map_err(|e| format!("{}: {e}", md_path.display()))?;
    let id = dir.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    let title = md.lines().find(|l| l.starts_with("# ")).ok_or("PACK.md has no '# Company - Role' title")?;
    let title = title[2..].trim();
    let (company, role) = title.split_once(" - ").ok_or("PACK.md title must be 'Company - Role'")?;
    let mut role = role.trim().to_string();
    // drop a trailing " - X go" go-marker
    if let Some((r, tail)) = role.rsplit_once(" - ") {
        if tail.ends_with(" go") && tail.len() <= 5 {
            role = r.to_string();
        }
    }
    let url = md
        .lines()
        .take(6)
        .find_map(|l| l.split_whitespace().find(|w| w.starts_with("https://")).map(str::to_string))
        .ok_or("PACK.md: no https posting link in the first lines")?;
    let link = crate::ledger::link_key(&url);
    let apply_url = (url != link).then_some(url);
    let location =
        md.lines().find_map(|l| l.strip_prefix("Location:")).map(|l| l.split('|').next().unwrap().trim().to_string());
    let relevance = md.lines().find_map(|l| l.strip_prefix("Why it fits:")).map(|l| scrub_phones(l.trim()));
    let excerpt_src = section(&md, "paste-ready")
        .or_else(|| section(&md, "cover"))
        .or_else(|| section(&md, "why"))
        .unwrap_or_default();
    let excerpt = shorten(&scrub_phones(&excerpt_src.replace("\n", " ")), 520);
    let mut pdfs: Vec<PathBuf> = std::fs::read_dir(dir)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.extension().is_some_and(|x| x == "pdf"))
        .collect();
    pdfs.sort();
    let cv_version = match pdfs.first() {
        Some(p) => {
            let bytes = std::fs::read(p).map_err(|e| e.to_string())?;
            let h = hex::encode(Sha256::digest(&bytes));
            format!("{}@{}", p.file_name().unwrap().to_string_lossy(), &h[..12])
        }
        None => "no CV PDF in pack".into(),
    };
    Ok(Pack {
        id,
        dir: dir.to_path_buf(),
        company: company.trim().to_string(),
        role,
        link,
        apply_url,
        location,
        cv_version,
        relevance,
        excerpt,
        needs: None,
        sha256: hash_dir(dir)?,
        domain: md
            .lines()
            .take(12)
            .find_map(|l| l.strip_prefix("Domain:"))
            .map(crate::audit::canonical_domain)
            .filter(|d| !d.is_empty()),
    })
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    pub fn fixture_pack(root: &Path, id: &str, company: &str) -> PathBuf {
        let d = root.join(id);
        std::fs::create_dir_all(&d).unwrap();
        std::fs::write(
            d.join("PACK.md"),
            format!(
                "# {company} - Senior Product Engineer - A go\nApply: https://jobs.ashbyhq.com/{id}/0000-1111/application\nLocation: Stockholm | Lane: Stockholm\n\nWhy it fits: Product engineering on a local-first agent tool.\n\n## Form\n- Name*: as usual\n- Phone*: call +99 99 999 99 99 if needed\n\n## Paste-ready answers\nI build calm, typed tools. Reach me at (099) 999-9999.\n\n## Decisions for you\n- none\n"
            ),
        )
        .unwrap();
        std::fs::write(d.join("Sample-CV.pdf"), b"%PDF-1.4 fictional").unwrap();
        d
    }

    #[test]
    fn scrub_removes_phone_like_runs_keeps_dates_and_ids() {
        let s = scrub_phones("call +99 99 999 99 99 or (099) 999-9999; posted 2026-10-27; KSP-108");
        assert!(!s.contains("999"), "{s}");
        assert!(s.contains("[phone removed]"));
        assert!(s.contains("2026-10-27") && s.contains("KSP-108"), "{s}");
    }

    #[test]
    fn load_parses_title_link_cv_relevance_excerpt() {
        let d = tempfile::tempdir().unwrap();
        let p = load(&fixture_pack(d.path(), "acme", "Acme Labs")).unwrap();
        assert_eq!(p.id, "acme");
        assert_eq!(p.company, "Acme Labs");
        assert_eq!(p.role, "Senior Product Engineer");
        assert_eq!(p.link, "https://jobs.ashbyhq.com/acme/0000-1111");
        assert_eq!(p.apply_url.as_deref(), Some("https://jobs.ashbyhq.com/acme/0000-1111/application"));
        assert!(p.cv_version.starts_with("Sample-CV.pdf@"), "{}", p.cv_version);
        assert_eq!(p.relevance.as_deref(), Some("Product engineering on a local-first agent tool."));
        assert!(p.excerpt.starts_with("I build calm, typed tools."), "{}", p.excerpt);
        assert!(!p.excerpt.contains("999"), "phone must be scrubbed: {}", p.excerpt);
        assert!(p.sha256.starts_with(HASH_SCHEME) && p.sha256.len() == HASH_SCHEME.len() + 64, "{}", p.sha256);
    }

    #[test]
    fn hash_frames_names_and_contents_so_file_boundaries_cannot_shift() {
        // re-review N4: name\0content\0 let one file "a" = "1\0b\02" equal files a="1", b="2"
        let d = tempfile::tempdir().unwrap();
        let (x, y) = (d.path().join("x"), d.path().join("y"));
        std::fs::create_dir_all(&x).unwrap();
        std::fs::create_dir_all(&y).unwrap();
        std::fs::write(x.join("a"), b"1\0b\x002").unwrap();
        std::fs::write(y.join("a"), b"1").unwrap();
        std::fs::write(y.join("b"), b"2").unwrap();
        assert_ne!(hash_dir(&x).unwrap(), hash_dir(&y).unwrap());
    }

    #[cfg(unix)]
    #[test]
    fn hash_refuses_symlinks_out_of_the_pack_and_loops() {
        let d = tempfile::tempdir().unwrap();
        let dir = fixture_pack(d.path(), "acme", "Acme");
        std::fs::write(d.path().join("outside.txt"), b"not in the pack").unwrap();
        std::os::unix::fs::symlink(d.path().join("outside.txt"), dir.join("leak.txt")).unwrap();
        assert!(hash_dir(&dir).unwrap_err().contains("symlink"));
        std::fs::remove_file(dir.join("leak.txt")).unwrap();
        std::os::unix::fs::symlink(&dir, dir.join("loop")).unwrap();
        assert!(hash_dir(&dir).unwrap_err().contains("symlink"));
    }

    #[test]
    fn hash_changes_when_any_file_changes() {
        let d = tempfile::tempdir().unwrap();
        let dir = fixture_pack(d.path(), "acme", "Acme");
        let a = hash_dir(&dir).unwrap();
        assert_eq!(a, hash_dir(&dir).unwrap());
        std::fs::write(dir.join("Sample-CV.pdf"), b"%PDF-1.4 changed").unwrap();
        assert_ne!(a, hash_dir(&dir).unwrap());
    }

    #[test]
    fn audit_key_prefers_domain_line_else_company() {
        let d = tempfile::tempdir().unwrap();
        let dir = fixture_pack(d.path(), "acme", "Acme Labs");
        assert_eq!(load(&dir).unwrap().audit_key(), "Acme Labs");
        let md = std::fs::read_to_string(dir.join("PACK.md")).unwrap();
        std::fs::write(dir.join("PACK.md"), md.replace("Location:", "Domain: https://www.Acme.example/\nLocation:"))
            .unwrap();
        let p = load(&dir).unwrap();
        assert_eq!(p.domain.as_deref(), Some("acme.example"));
        assert_eq!(p.audit_key(), "acme.example");
    }

    #[test]
    fn missing_pack_md_is_an_error() {
        let d = tempfile::tempdir().unwrap();
        assert!(load(d.path()).unwrap_err().contains("PACK.md"));
    }
}
