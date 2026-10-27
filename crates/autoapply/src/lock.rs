//! Submit lock: one live run per ledger from gate through click to record. The lock is a file
//! `<ledger>.lock` created exclusively (O_EXCL) holding a random token; `gate --live` needs that
//! token. A crashed run leaves the lock behind: live stays refused until a person checks the
//! last submission and removes the file (fail closed).
use std::path::{Path, PathBuf};

/// The ledger as one physical file: no symlink, no second hard link, canonical path. Every
/// alias of a ledger must map to the same lock, so aliases are refused outright.
pub fn resolve_ledger(ledger: &Path) -> Result<PathBuf, String> {
    let md = std::fs::symlink_metadata(ledger).map_err(|e| format!("ledger {}: {e}", ledger.display()))?;
    if md.file_type().is_symlink() {
        return Err(format!("ledger {} is a symlink: pass the real file", ledger.display()));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if md.nlink() > 1 {
            return Err(format!("ledger {} has another hard link: refuse (two names, two locks)", ledger.display()));
        }
    }
    std::fs::canonicalize(ledger).map_err(|e| format!("ledger {}: {e}", ledger.display()))
}

pub fn lock_path(ledger: &Path) -> Result<PathBuf, String> {
    let mut s = resolve_ledger(ledger)?.into_os_string();
    s.push(".lock");
    Ok(PathBuf::from(s))
}

fn token() -> Result<String, String> {
    use std::io::Read;
    let mut b = [0u8; 16];
    std::fs::File::open("/dev/urandom").and_then(|mut f| f.read_exact(&mut b)).map_err(|e| format!("urandom: {e}"))?;
    Ok(hex::encode(b))
}

/// Take the lock or fail if anyone holds it. Returns the token.
pub fn acquire(ledger: &Path, now: &str) -> Result<String, String> {
    use std::io::Write;
    let p = lock_path(ledger)?;
    let t = token()?;
    let mut f = std::fs::OpenOptions::new().write(true).create_new(true).open(&p).map_err(|e| {
        if e.kind() == std::io::ErrorKind::AlreadyExists {
            let held = std::fs::read_to_string(&p).unwrap_or_default();
            let since = held.lines().nth(2).unwrap_or("?").to_string();
            format!(
                "locked: {} held since {since} by another run (remove it only after checking that run)",
                p.display()
            )
        } else {
            format!("{}: {e}", p.display())
        }
    })?;
    f.write_all(format!("{t}\n{}\n{now}\n", std::process::id()).as_bytes()).map_err(|e| e.to_string())?;
    Ok(t)
}

/// Ok when `token` is the current holder's.
pub fn holds(ledger: &Path, token: &str) -> Result<(), String> {
    let p = lock_path(ledger)?;
    let held = std::fs::read_to_string(&p).map_err(|_| format!("no submit lock held ({} absent)", p.display()))?;
    match held.lines().next() {
        Some(t) if !token.is_empty() && t == token => Ok(()),
        _ => Err(format!("submit lock {} is held by another run", p.display())),
    }
}

pub fn release(ledger: &Path, token: &str) -> Result<(), String> {
    holds(ledger, token)?;
    std::fs::remove_file(lock_path(ledger)?).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exclusive_token_bound_release() {
        let d = tempfile::tempdir().unwrap();
        let l = d.path().join("ledger.jsonl");
        std::fs::write(&l, "").unwrap();
        let t = acquire(&l, "t0").unwrap();
        assert!(acquire(&l, "t1").unwrap_err().contains("locked"));
        holds(&l, &t).unwrap();
        assert!(holds(&l, "nope").is_err() && holds(&l, "").is_err());
        assert!(release(&l, "nope").is_err());
        release(&l, &t).unwrap();
        assert!(holds(&l, &t).unwrap_err().contains("no submit lock"));
        acquire(&l, "t2").unwrap();
    }
}
