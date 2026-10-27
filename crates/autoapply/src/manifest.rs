//! Signed approval manifest. The preview page records decisions; `sign` re-hashes each pack
//! and HMAC-SHA256-signs with a local key (~/.kanithanj/approval.key, 0600, never printed).
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Entry {
    pub pack_id: String,
    pub pack_dir: String,
    pub company: String,
    pub role: String,
    pub link: String,
    /// "approve" | "skip"
    pub decision: String,
    pub pack_sha256: String,
    /// Company audit verdict and time as shown on the preview; signed, so any change breaks the signature.
    #[serde(default = "unaudited")]
    pub audit_verdict: String,
    #[serde(default)]
    pub audited_at: Option<String>,
    /// Explicit "I reviewed the flags" tick (required for a flag verdict).
    #[serde(default)]
    pub flags_reviewed: bool,
}

fn unaudited() -> String {
    "unaudited".into()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Manifest {
    pub version: u32,
    pub created_at: String,
    pub entries: Vec<Entry>,
    #[serde(default)]
    pub signature: Option<String>,
}

/// Canonical bytes that get signed: the manifest with `signature` = None, compact JSON.
pub fn signing_bytes(m: &Manifest) -> Vec<u8> {
    let mut c = m.clone();
    c.signature = None;
    serde_json::to_vec(&c).expect("manifest serializes")
}

pub fn hmac_hex(key: &[u8], msg: &[u8]) -> String {
    use hmac::{Hmac, Mac};
    let mut mac = Hmac::<sha2::Sha256>::new_from_slice(key).expect("hmac takes any key length");
    mac.update(msg);
    hex::encode(mac.finalize().into_bytes())
}

fn ct_eq(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// THE key loader (sign, verify-manifest, gate, record): at least 32 bytes and, on unix, no
/// group/other permission bits (mode 0600). Never logs the key.
pub fn load_key(path: &Path) -> Result<Vec<u8>, String> {
    let md = std::fs::metadata(path).map_err(|e| format!("key {}: {e}", path.display()))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = md.permissions().mode() & 0o777;
        if mode & 0o077 != 0 {
            return Err(format!("key {} has mode {mode:o}: must be 0600 (chmod 600)", path.display()));
        }
    }
    let _ = md;
    let k = std::fs::read(path).map_err(|e| format!("read key {}: {e}", path.display()))?;
    if k.len() < 32 {
        return Err(format!("key {} is shorter than 32 bytes", path.display()));
    }
    Ok(k)
}

/// Load the key (see load_key), creating 32 random bytes with mode 0600 if missing; a new
/// parent directory (e.g. ~/.kanithanj) is created 0700.
pub fn load_or_create_key(path: &Path) -> Result<Vec<u8>, String> {
    if path.exists() {
        return load_key(path);
    }
    if let Some(parent) = path.parent() {
        let mut b = std::fs::DirBuilder::new();
        b.recursive(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            b.mode(0o700);
        }
        b.create(parent).map_err(|e| e.to_string())?;
    }
    let mut key = vec![0u8; 32];
    use std::io::Read;
    std::fs::File::open("/dev/urandom")
        .and_then(|mut f| f.read_exact(&mut key))
        .map_err(|e| format!("urandom: {e}"))?;
    let mut opts = std::fs::OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    use std::io::Write;
    opts.open(path).and_then(|mut f| f.write_all(&key)).map_err(|e| format!("write key {}: {e}", path.display()))?;
    Ok(key)
}

pub fn sign(m: &mut Manifest, key: &[u8]) {
    m.signature = Some(hmac_hex(key, &signing_bytes(m)));
}

/// Each pack_id may appear once: two `--pack-root`s with the same folder name are ambiguous.
/// Every entry must carry the current pack-hash scheme tag; older approvals are void.
pub fn check_hash_scheme(m: &Manifest) -> Result<(), String> {
    for e in &m.entries {
        if !e.pack_sha256.starts_with(crate::pack::HASH_SCHEME) {
            return Err(format!(
                "pack {}: approval uses an old pack-hash scheme (no {} tag): void, re-approve",
                e.pack_id,
                crate::pack::HASH_SCHEME
            ));
        }
    }
    Ok(())
}

pub fn check_unique_ids(m: &Manifest) -> Result<(), String> {
    let mut ids = std::collections::BTreeSet::new();
    match m.entries.iter().find(|e| !ids.insert(e.pack_id.as_str())) {
        Some(e) => Err(format!("manifest has a duplicate pack_id {:?}: refuse (ambiguous approval)", e.pack_id)),
        None => Ok(()),
    }
}

/// Signature and unique pack ids only (no pack hashing).
pub fn verify_signature(m: &Manifest, key: &[u8]) -> Result<(), String> {
    let sig = m.signature.as_deref().ok_or("manifest is unsigned: run `kanithanj-apply sign` first")?;
    if !ct_eq(sig, &hmac_hex(key, &signing_bytes(m))) {
        return Err("signature mismatch: manifest edited or signed with another key".into());
    }
    check_unique_ids(m)?;
    check_hash_scheme(m)
}

/// After a live submit: the signed manifest approves this pack folder. Nothing else is
/// re-checked (kill, rails, audit, pack hash): the form is already sent and must be recorded.
pub fn approved_for_record<'a>(m: &'a Manifest, key: &[u8], pack_dir: &Path) -> Result<&'a Entry, String> {
    verify_signature(m, key)?;
    let canon = |d: &Path| std::fs::canonicalize(d).map_err(|err| format!("{}: {err}", d.display()));
    let me = canon(pack_dir)?;
    let e = m
        .entries
        .iter()
        .find(|e| canon(Path::new(&e.pack_dir)).is_ok_and(|d| d == me))
        .ok_or(format!("pack {} is not in the signed manifest", pack_dir.display()))?;
    if e.decision != "approve" {
        return Err(format!("pack {} decision is {:?}: not approved", e.pack_id, e.decision));
    }
    Ok(e)
}

/// Check signature, then that every entry's pack still hashes to the approved sha256.
pub fn verify(m: &Manifest, key: &[u8]) -> Result<(), String> {
    verify_signature(m, key)?;
    for e in &m.entries {
        let now = crate::pack::hash_dir(Path::new(&e.pack_dir))?;
        if now != e.pack_sha256 {
            return Err(format!(
                "pack {} changed after approval (sha256 {} != approved {})",
                e.pack_id,
                &now[..12],
                &e.pack_sha256[..12.min(e.pack_sha256.len())]
            ));
        }
    }
    Ok(())
}

/// Live gate helper: the pack must be an approved, signed, unchanged entry, and the pack being
/// gated must be the very folder (canonical path) and content (sha256) that was approved.
pub fn approved_entry<'a>(m: &'a Manifest, key: &[u8], p: &crate::pack::Pack) -> Result<&'a Entry, String> {
    verify(m, key)?;
    let pack_id = &p.id;
    let e = m.entries.iter().find(|e| &e.pack_id == pack_id).ok_or(format!("pack {pack_id} not in manifest"))?;
    if e.decision != "approve" {
        return Err(format!("pack {pack_id} decision is {:?} (skip): not approved", e.decision));
    }
    let canon = |d: &Path| std::fs::canonicalize(d).map_err(|err| format!("{}: {err}", d.display()));
    if canon(&p.dir)? != canon(Path::new(&e.pack_dir))? {
        return Err(format!(
            "pack {pack_id}: approval is for a different pack folder ({}), not {}",
            e.pack_dir,
            p.dir.display()
        ));
    }
    if p.sha256 != e.pack_sha256 {
        return Err(format!("pack {pack_id}: content differs from the approved sha256: re-approve"));
    }
    Ok(e)
}

/// Re-check every approved entry against the audit store now: verdict must allow approval
/// (pass, or flag + reviewed tick) and still equal what the preview showed. Fail closed.
pub fn check_audits(
    m: &Manifest,
    src: &dyn crate::audit::AuditSource,
    now: chrono::DateTime<chrono::FixedOffset>,
) -> Result<(), String> {
    for e in m.entries.iter().filter(|e| e.decision == "approve") {
        check_entry_audit(e, src, now)?;
    }
    Ok(())
}

/// One entry: store must allow it now, and must still say what was approved.
pub fn check_entry_audit(
    e: &Entry,
    src: &dyn crate::audit::AuditSource,
    now: chrono::DateTime<chrono::FixedOffset>,
) -> Result<(), String> {
    let p = crate::pack::load(Path::new(&e.pack_dir))?;
    let info = src.status(&p.audit_key(), now).map_err(|err| format!("pack {}: {err}", e.pack_id))?;
    crate::audit::allows(&info, e.flags_reviewed).map_err(|err| format!("pack {}: {err}", e.pack_id))?;
    if info.verdict.as_str() != e.audit_verdict || info.audited_at != e.audited_at {
        return Err(format!(
            "pack {}: company audit changed since the preview ({} -> {}): regenerate and re-approve",
            e.pack_id,
            e.audit_verdict,
            info.verdict.as_str()
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pack;

    #[test]
    fn hmac_matches_rfc4231_case_2() {
        assert_eq!(
            hmac_hex(b"Jefe", b"what do ya want for nothing?"),
            "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"
        );
    }

    fn manifest(root: &Path) -> Manifest {
        let a = pack::load(&pack::tests::fixture_pack(root, "acme", "Acme")).unwrap();
        let b = pack::load(&pack::tests::fixture_pack(root, "beta", "Beta")).unwrap();
        let e = |p: &pack::Pack, d: &str| Entry {
            pack_id: p.id.clone(),
            pack_dir: p.dir.display().to_string(),
            company: p.company.clone(),
            role: p.role.clone(),
            link: p.link.clone(),
            decision: d.into(),
            pack_sha256: p.sha256.clone(),
            audit_verdict: "pass".into(),
            audited_at: Some("2026-10-27T01:00:00+01:00".into()),
            flags_reviewed: false,
        };
        Manifest {
            version: 1,
            created_at: "2026-10-27T08:15:00+01:00".into(),
            entries: vec![e(&a, "approve"), e(&b, "skip")],
            signature: None,
        }
    }

    #[test]
    fn signed_manifest_with_an_old_untagged_hash_is_void() {
        // re-review N4: a v1 (untagged) hash must be rejected, not silently compared
        let d = tempfile::tempdir().unwrap();
        let key = b"k".repeat(32);
        let mut m = manifest(d.path());
        m.entries[0].pack_sha256 = m.entries[0].pack_sha256.trim_start_matches(pack::HASH_SCHEME).to_string();
        sign(&mut m, &key);
        assert!(verify(&m, &key).unwrap_err().contains("old pack-hash scheme"));
    }

    #[test]
    fn sign_then_verify_ok_and_tamper_fails() {
        let d = tempfile::tempdir().unwrap();
        let key = b"k".repeat(32);
        let mut m = manifest(d.path());
        sign(&mut m, &key);
        assert_eq!(m.signature.as_ref().unwrap().len(), 64);
        verify(&m, &key).unwrap();
        assert!(verify(&m, b"other-key").unwrap_err().contains("signature"));
        let mut t = m.clone();
        t.entries[1].decision = "approve".into();
        assert!(verify(&t, &key).unwrap_err().contains("signature"));
        let mut u = m.clone();
        u.signature = None;
        assert!(verify(&u, &key).unwrap_err().contains("unsigned"));
    }

    #[test]
    fn pack_changed_after_approval_fails_verify() {
        let d = tempfile::tempdir().unwrap();
        let key = b"k".repeat(32);
        let mut m = manifest(d.path());
        sign(&mut m, &key);
        std::fs::write(d.path().join("acme/PACK.md"), "# Acme - edited\n").unwrap();
        let e = verify(&m, &key).unwrap_err();
        assert!(e.contains("acme") && e.contains("changed"), "{e}");
    }

    #[test]
    fn approved_entry_refuses_skipped_and_unknown() {
        let d = tempfile::tempdir().unwrap();
        let key = b"k".repeat(32);
        let mut m = manifest(d.path());
        sign(&mut m, &key);
        let load = |id: &str| pack::load(&d.path().join(id)).unwrap();
        assert_eq!(approved_entry(&m, &key, &load("acme")).unwrap().pack_id, "acme");
        assert!(approved_entry(&m, &key, &load("beta")).unwrap_err().contains("skip"));
        let nope = pack::load(&pack::tests::fixture_pack(d.path(), "nope", "Nope")).unwrap();
        assert!(approved_entry(&m, &key, &nope).unwrap_err().contains("not in manifest"));
    }

    #[cfg(unix)]
    #[test]
    fn key_created_0600_and_stable() {
        use std::os::unix::fs::PermissionsExt;
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("sub/approval.key");
        let k1 = load_or_create_key(&p).unwrap();
        assert_eq!(k1.len(), 32);
        assert_eq!(std::fs::metadata(&p).unwrap().permissions().mode() & 0o777, 0o600);
        assert_eq!(k1, load_or_create_key(&p).unwrap());
    }

    use crate::audit::{
        tests::{info, Fake},
        Verdict,
    };
    fn now() -> chrono::DateTime<chrono::FixedOffset> {
        chrono::DateTime::parse_from_rfc3339("2026-10-27T10:00:00+01:00").unwrap()
    }
    fn fake(v: Verdict) -> Fake {
        Fake([("Acme".to_string(), info(v))].into_iter().collect(), false)
    }

    #[test]
    fn check_audits_per_verdict() {
        let d = tempfile::tempdir().unwrap();
        let m = manifest(d.path());
        check_audits(&m, &fake(Verdict::Pass), now()).unwrap();
        for v in [Verdict::Block, Verdict::Unaudited, Verdict::Stale] {
            let e = check_audits(&m, &fake(v), now()).unwrap_err();
            assert!(e.contains("acme") && e.contains(v.as_str()), "{e}");
        }
        // skipped entries (beta) are never looked up: Fake has no Beta -> unaudited, still ok
    }

    #[test]
    fn flag_needs_reviewed_tick_and_matching_preview_verdict() {
        let d = tempfile::tempdir().unwrap();
        let mut m = manifest(d.path());
        m.entries[0].audit_verdict = "flag".into();
        assert!(check_audits(&m, &fake(Verdict::Flag), now()).unwrap_err().contains("reviewed"));
        m.entries[0].flags_reviewed = true;
        check_audits(&m, &fake(Verdict::Flag), now()).unwrap();
        // preview said flag, store now says pass: changed since preview -> refuse (re-preview)
        assert!(check_audits(&m, &fake(Verdict::Pass), now()).unwrap_err().contains("changed"));
    }

    #[test]
    fn page_claiming_pass_cannot_override_store() {
        // bypass: HTML edited so the entry claims pass while the store says block
        let d = tempfile::tempdir().unwrap();
        let m = manifest(d.path());
        assert!(check_audits(&m, &fake(Verdict::Block), now()).unwrap_err().contains("block"));
    }

    #[test]
    fn store_unreadable_fails_closed() {
        let d = tempfile::tempdir().unwrap();
        let m = manifest(d.path());
        assert!(check_audits(&m, &Fake(Default::default(), true), now()).is_err());
    }

    #[test]
    fn audit_fields_are_signed() {
        let d = tempfile::tempdir().unwrap();
        let key = b"k".repeat(32);
        let mut m = manifest(d.path());
        sign(&mut m, &key);
        for f in [
            |m: &mut Manifest| m.entries[0].audit_verdict = "block".into(),
            |m: &mut Manifest| m.entries[0].audited_at = Some("2026-01-01T00:00:00+01:00".into()),
            |m: &mut Manifest| m.entries[0].flags_reviewed = true,
        ] {
            let mut t = m.clone();
            f(&mut t);
            assert!(verify(&t, &key).unwrap_err().contains("signature"));
        }
    }

    #[cfg(unix)]
    #[test]
    fn load_key_enforces_length_and_mode_and_dir_is_0700() {
        // review #18
        use std::os::unix::fs::PermissionsExt;
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("kk/approval.key");
        load_or_create_key(&p).unwrap();
        assert_eq!(std::fs::metadata(d.path().join("kk")).unwrap().permissions().mode() & 0o777, 0o700);
        assert_eq!(load_key(&p).unwrap().len(), 32);
        std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o644)).unwrap();
        assert!(load_key(&p).unwrap_err().contains("0600"));
        assert!(load_or_create_key(&p).unwrap_err().contains("0600"));
        let short = d.path().join("short.key");
        std::fs::write(&short, b"x").unwrap();
        std::fs::set_permissions(&short, std::fs::Permissions::from_mode(0o600)).unwrap();
        assert!(load_key(&short).unwrap_err().contains("32"));
        assert!(load_key(&d.path().join("none.key")).is_err());
    }
}
