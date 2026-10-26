//! Versioned CV release: `<out>/v<N>/{cv.pdf, public.json, manifest.json}`.
//! Input is parsed once at the boundary; projection, digest and version picking are pure.
use serde_json::Value;
use std::path::{Path, PathBuf};

pub const RELEASE_FORMAT: u64 = 1;

/// Parse CV bytes once; reject anything that is not a schema-1 object with a `person` object.
pub fn parse_cv(_bytes: &[u8]) -> Result<Value, String> {
    Err("unimplemented".into())
}

/// Site-safe projection: every `phone` key removed, at any depth.
pub fn public_projection(_cv: &Value) -> Value {
    Value::Null
}

pub fn sha256_hex(_bytes: &[u8]) -> String {
    String::new()
}

/// Digest of everything that determines the outputs (data, template sources, options).
pub fn input_digest(
    _data: &[u8],
    _template_files: &[(String, Vec<u8>)],
    _template: &str,
    _w: &str,
    _epoch: u64,
) -> String {
    String::new()
}

#[derive(Debug, PartialEq)]
pub struct Outcome {
    pub dir: PathBuf,
    pub version: u64,
    pub reused: bool,
}

/// Build closure: (staged data path, pdf output path) -> Ok when the PDF passed verify.
pub fn release<B>(
    _data: &Path,
    _out: &Path,
    _template: &str,
    _w: &str,
    _template_files: &[(String, Vec<u8>)],
    _epoch: u64,
    _build: B,
) -> Result<Outcome, String>
where
    B: Fn(&Path, &Path) -> Result<(), String>,
{
    Err("unimplemented".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::cell::Cell;

    const PHONE: &str = "+1 555 0199";

    fn fixture() -> Value {
        json!({"schema": 1, "person": {"name": "Alex Example", "email": "alex@example.com", "phone": PHONE,
               "links": [{"label": "site", "url": "https://example.com", "kind": "site"}]},
               "experience": [{"id": "exp.a", "title": "Engineer", "org": "Example Co", "contact": {"phone": PHONE}}]})
    }

    fn tfiles() -> Vec<(String, Vec<u8>)> {
        vec![("ledger/main.typ".into(), b"// t".to_vec())]
    }

    fn write_data(dir: &Path, v: &Value) -> PathBuf {
        let p = dir.join("cv.json");
        std::fs::write(&p, serde_json::to_vec_pretty(v).unwrap()).unwrap();
        p
    }

    // Fake build: writes a PDF whose bytes depend only on the staged data (like typst with a pinned epoch).
    fn fake_build(calls: &Cell<u32>) -> impl Fn(&Path, &Path) -> Result<(), String> + '_ {
        move |data: &Path, pdf: &Path| {
            calls.set(calls.get() + 1);
            let d = std::fs::read(data).map_err(|e| e.to_string())?;
            std::fs::write(pdf, [b"%PDF-fake\n".as_slice(), &d].concat()).map_err(|e| e.to_string())
        }
    }

    #[test]
    fn parse_rejects_non_cv_and_accepts_fixture() {
        assert!(parse_cv(b"not json").is_err());
        assert!(parse_cv(br#"{"schema": 2, "person": {}}"#).is_err());
        assert!(parse_cv(br#"{"schema": 1}"#).is_err());
        let v = parse_cv(serde_json::to_vec(&fixture()).unwrap().as_slice()).unwrap();
        assert_eq!(v["person"]["name"], "Alex Example");
    }

    #[test]
    fn projection_strips_every_phone_and_keeps_the_rest() {
        let p = public_projection(&fixture());
        let s = serde_json::to_string(&p).unwrap();
        assert!(!s.contains("phone"), "{s}");
        assert!(!s.contains("555"), "{s}");
        assert_eq!(p["person"]["email"], "alex@example.com");
        assert_eq!(p["experience"][0]["org"], "Example Co");
        assert_eq!(p["person"]["links"][0]["url"], "https://example.com");
    }

    #[test]
    fn digest_is_stable_and_sensitive() {
        let a = input_digest(b"x", &tfiles(), "ledger", "SI", 0);
        assert_eq!(a.len(), 64);
        assert_eq!(a, input_digest(b"x", &tfiles(), "ledger", "SI", 0));
        assert_ne!(a, input_digest(b"y", &tfiles(), "ledger", "SI", 0));
        assert_ne!(a, input_digest(b"x", &tfiles(), "ledger", "AI", 0));
        assert_ne!(a, input_digest(b"x", &[], "ledger", "SI", 0));
        assert_ne!(a, input_digest(b"x", &tfiles(), "ledger", "SI", 1));
        assert_eq!(sha256_hex(b"abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    }

    #[test]
    fn release_writes_v1_with_manifest_and_redacted_public_json() {
        let tmp = tempfile::tempdir().unwrap();
        let data = write_data(tmp.path(), &fixture());
        let out = tmp.path().join("out");
        let calls = Cell::new(0);
        let o = release(&data, &out, "ledger", "SI", &tfiles(), 0, fake_build(&calls)).unwrap();
        assert_eq!(o, Outcome { dir: out.join("v1"), version: 1, reused: false });
        let m: Value = serde_json::from_slice(&std::fs::read(o.dir.join("manifest.json")).unwrap()).unwrap();
        assert_eq!(m["schema_version"], 1);
        assert_eq!(m["release_format"], RELEASE_FORMAT);
        assert_eq!(m["version"], 1);
        assert_eq!(m["template"], "ledger");
        for f in ["cv.pdf", "public.json"] {
            let bytes = std::fs::read(o.dir.join(f)).unwrap();
            assert_eq!(m["files"][f], sha256_hex(&bytes), "{f}");
        }
        let names: Vec<_> =
            std::fs::read_dir(&out).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
        assert_eq!(names.iter().filter(|n| n.starts_with('.')).count(), 0, "staging left behind: {names:?}");
        for f in ["public.json", "manifest.json"] {
            let s = std::fs::read_to_string(o.dir.join(f)).unwrap();
            assert!(!s.contains(PHONE) && !s.contains("phone"), "{f} leaks phone");
        }
        assert_eq!(std::fs::read_to_string(out.join("LATEST")).unwrap().trim(), "v1");
    }

    #[test]
    fn rerun_same_input_reuses_and_is_byte_identical() {
        let tmp = tempfile::tempdir().unwrap();
        let data = write_data(tmp.path(), &fixture());
        let out = tmp.path().join("out");
        let calls = Cell::new(0);
        let a = release(&data, &out, "ledger", "SI", &tfiles(), 0, fake_build(&calls)).unwrap();
        let snap = |d: &Path| ["cv.pdf", "public.json", "manifest.json"].map(|f| std::fs::read(d.join(f)).unwrap());
        let before = snap(&a.dir);
        let b = release(&data, &out, "ledger", "SI", &tfiles(), 0, fake_build(&calls)).unwrap();
        assert_eq!(b, Outcome { dir: out.join("v1"), version: 1, reused: true });
        assert_eq!(calls.get(), 1, "second run must not rebuild");
        assert_eq!(before, snap(&b.dir));
        assert!(!out.join("v2").exists());
    }

    #[test]
    fn changed_input_bumps_version() {
        let tmp = tempfile::tempdir().unwrap();
        let out = tmp.path().join("out");
        let calls = Cell::new(0);
        let data = write_data(tmp.path(), &fixture());
        release(&data, &out, "ledger", "SI", &tfiles(), 0, fake_build(&calls)).unwrap();
        let mut f = fixture();
        f["person"]["name"] = json!("Sam Sample");
        let data = write_data(tmp.path(), &f);
        let o = release(&data, &out, "ledger", "SI", &tfiles(), 0, fake_build(&calls)).unwrap();
        assert_eq!((o.version, o.reused), (2, false));
        assert_eq!(std::fs::read_to_string(out.join("LATEST")).unwrap().trim(), "v2");
    }

    #[test]
    fn crash_rerun_cleans_staging_and_failed_build_writes_nothing() {
        let tmp = tempfile::tempdir().unwrap();
        let data = write_data(tmp.path(), &fixture());
        let out = tmp.path().join("out");
        // simulated crash mid-release: half-written staging dir
        std::fs::create_dir_all(out.join(".staging-v1")).unwrap();
        std::fs::write(out.join(".staging-v1/cv.pdf"), b"partial").unwrap();
        let fail = |_: &Path, _: &Path| -> Result<(), String> { Err("verify failed: G5".into()) };
        assert!(release(&data, &out, "ledger", "SI", &tfiles(), 0, fail).is_err());
        assert!(!out.join("v1").exists());
        let calls = Cell::new(0);
        let o = release(&data, &out, "ledger", "SI", &tfiles(), 0, fake_build(&calls)).unwrap();
        assert_eq!((o.version, o.reused), (1, false));
        let left: Vec<_> = std::fs::read_dir(&out)
            .unwrap()
            .map(|e| e.unwrap().file_name())
            .filter(|n| n.to_string_lossy().starts_with('.'))
            .collect();
        assert!(left.is_empty(), "{left:?}");
        // a v-dir whose files no longer match its manifest is not reused
        std::fs::write(o.dir.join("cv.pdf"), b"tampered").unwrap();
        let o2 = release(&data, &out, "ledger", "SI", &tfiles(), 0, fake_build(&calls)).unwrap();
        assert_eq!((o2.version, o2.reused), (2, false));
    }
}
