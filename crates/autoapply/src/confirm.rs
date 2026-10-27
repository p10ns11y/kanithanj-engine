//! Human confirmation before `sign`: a person at a terminal types a phrase that names how many
//! packs they approve, after seeing every approved entry. Injectable so tests need no TTY.
use crate::manifest::{self, Manifest};

pub trait Confirm {
    /// Ok only when a person can answer (real: stdin is a TTY and /dev/tty opens).
    fn present(&self) -> Result<(), String>;
    /// Show `prompt`, return the typed line.
    fn ask(&mut self, prompt: &str) -> Result<String, String>;
}

/// What the person must type: names the number of approvals, so a stray "y" does nothing.
pub fn phrase(n: usize) -> String {
    format!("I approve {n}")
}

fn prompt(m: &Manifest) -> (String, usize) {
    let ap: Vec<_> = m.entries.iter().filter(|e| e.decision == "approve").collect();
    let mut p = format!("About to sign {} approval(s). Each one may be submitted live:\n", ap.len());
    for (i, e) in ap.iter().enumerate() {
        let tick = if e.flags_reviewed { ", flags reviewed" } else { "" };
        p += &format!(
            "  {}. {} | {} - {} | {} | audit {}{tick}\n",
            i + 1,
            e.pack_id,
            e.company,
            e.role,
            e.link,
            e.audit_verdict
        );
    }
    p += &format!("Type exactly \"{}\" to sign, anything else cancels: ", phrase(ap.len()));
    (p, ap.len())
}

/// Ask a present person to confirm every approve entry, then sign. Nothing is signed otherwise.
pub fn sign_confirmed(m: &mut Manifest, key: &[u8], c: &mut dyn Confirm) -> Result<(), String> {
    c.present()?;
    let (p, n) = prompt(m);
    let typed = c.ask(&p)?;
    if typed.trim() != phrase(n) {
        return Err("confirmation did not match: nothing signed".into());
    }
    manifest::sign(m, key);
    Ok(())
}

/// The real source: stdin must be a terminal, and the answer is read from /dev/tty.
pub struct Tty;
impl Confirm for Tty {
    fn present(&self) -> Result<(), String> {
        use std::io::IsTerminal;
        if !std::io::stdin().is_terminal() {
            return Err("sign needs you at a terminal: stdin is not a TTY (scripts and agents cannot sign)".into());
        }
        std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .open("/dev/tty")
            .map(drop)
            .map_err(|e| format!("sign needs a TTY: /dev/tty: {e}"))
    }
    fn ask(&mut self, prompt: &str) -> Result<String, String> {
        use std::io::{BufRead, Write};
        let mut tty = std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .open("/dev/tty")
            .map_err(|e| format!("/dev/tty: {e}"))?;
        tty.write_all(prompt.as_bytes()).map_err(|e| e.to_string())?;
        let mut line = String::new();
        std::io::BufReader::new(tty).read_line(&mut line).map_err(|e| e.to_string())?;
        Ok(line)
    }
}

/// TEST-ONLY confirmation (cargo feature `test-only-confirm`, never in a default build):
/// the "typed" line comes from $KANITHANJ_TEST_ONLY_CONFIRM. The binary additionally refuses
/// it unless --key names a non-default key, so it can never sign with the real approval key.
#[cfg(feature = "test-only-confirm")]
pub struct TestOnlyEnv(pub String);
#[cfg(feature = "test-only-confirm")]
impl Confirm for TestOnlyEnv {
    fn present(&self) -> Result<(), String> {
        Ok(())
    }
    fn ask(&mut self, prompt: &str) -> Result<String, String> {
        eprintln!("{prompt}[TEST-ONLY confirmation from KANITHANJ_TEST_ONLY_CONFIRM]");
        Ok(self.0.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::manifest::Entry;

    struct Fake {
        tty: bool,
        typed: String,
        shown: String,
    }
    impl Confirm for Fake {
        fn present(&self) -> Result<(), String> {
            if self.tty {
                Ok(())
            } else {
                Err("not a TTY".into())
            }
        }
        fn ask(&mut self, prompt: &str) -> Result<String, String> {
            self.shown = prompt.to_string();
            Ok(self.typed.clone())
        }
    }
    fn m() -> Manifest {
        let e = |id: &str, d: &str| Entry {
            pack_id: id.into(),
            pack_dir: format!("/packs/{id}"),
            company: format!("{id} Co"),
            role: "Engineer".into(),
            link: format!("https://jobs.example.test/{id}/1"),
            decision: d.into(),
            pack_sha256: "0".repeat(64),
            audit_verdict: "pass".into(),
            audited_at: None,
            flags_reviewed: false,
        };
        Manifest {
            version: 1,
            created_at: "2026-10-27T08:00:00+01:00".into(),
            entries: vec![e("alpha", "approve"), e("beta", "skip"), e("gamma", "approve")],
            signature: None,
        }
    }

    #[test]
    fn refuses_without_a_person_at_a_terminal() {
        let mut man = m();
        let mut f = Fake { tty: false, typed: phrase(2), shown: String::new() };
        let e = sign_confirmed(&mut man, b"k", &mut f).unwrap_err();
        assert!(e.contains("TTY"), "{e}");
        assert!(man.signature.is_none() && f.shown.is_empty());
    }

    #[test]
    fn lists_every_approved_entry_and_needs_the_exact_phrase() {
        let mut man = m();
        let mut f = Fake { tty: true, typed: "yes".into(), shown: String::new() };
        assert!(sign_confirmed(&mut man, b"k", &mut f).unwrap_err().contains("did not match"));
        assert!(man.signature.is_none());
        assert!(f.shown.contains("alpha") && f.shown.contains("gamma") && !f.shown.contains("beta Co"), "{}", f.shown);
        assert!(f.shown.contains("https://jobs.example.test/alpha/1"));
        assert!(f.shown.contains(&phrase(2)));
        let mut f = Fake { tty: true, typed: format!("  {}\n", phrase(2)), shown: String::new() };
        sign_confirmed(&mut man, b"k", &mut f).unwrap();
        assert!(man.signature.is_some());
    }
}
