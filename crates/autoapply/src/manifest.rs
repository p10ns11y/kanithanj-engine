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

/// Load the key, creating 32 random bytes with mode 0600 if missing. Never logs the key.
pub fn load_or_create_key(path: &Path) -> Result<Vec<u8>, String> {
    if path.is_file() {
        let k = std::fs::read(path).map_err(|e| format!("read key {}: {e}", path.display()))?;
        if k.len() < 32 {
            return Err(format!("key {} is shorter than 32 bytes", path.display()));
        }
        return Ok(k);
    }
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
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

/// Check signature, then that every entry's pack still hashes to the approved sha256.
pub fn verify(m: &Manifest, key: &[u8]) -> Result<(), String> {
    let sig = m.signature.as_deref().ok_or("manifest is unsigned: run `kanithanj-apply sign` first")?;
    if !ct_eq(sig, &hmac_hex(key, &signing_bytes(m))) {
        return Err("signature mismatch: manifest edited or signed with another key".into());
    }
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

/// Live gate helper: the pack must be an approved, signed, unchanged entry.
pub fn approved_entry<'a>(m: &'a Manifest, key: &[u8], pack_id: &str) -> Result<&'a Entry, String> {
    verify(m, key)?;
    let e = m.entries.iter().find(|e| e.pack_id == pack_id).ok_or(format!("pack {pack_id} not in manifest"))?;
    if e.decision != "approve" {
        return Err(format!("pack {pack_id} decision is {:?} (skip): not approved", e.decision));
    }
    Ok(e)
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
        };
        Manifest {
            version: 1,
            created_at: "2026-10-27T08:15:00+01:00".into(),
            entries: vec![e(&a, "approve"), e(&b, "skip")],
            signature: None,
        }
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
        assert_eq!(approved_entry(&m, &key, "acme").unwrap().pack_id, "acme");
        assert!(approved_entry(&m, &key, "beta").unwrap_err().contains("skip"));
        assert!(approved_entry(&m, &key, "nope").unwrap_err().contains("not in manifest"));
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
}
