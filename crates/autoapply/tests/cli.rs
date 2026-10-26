//! End-to-end over the binary with a temp HOME and the fictional fixture pack.
use std::path::{Path, PathBuf};
use std::process::Command;

fn bin(home: &Path) -> Command {
    let mut c = Command::new(env!("CARGO_BIN_EXE_kanithanj-apply"));
    c.env("HOME", home).env_remove("KANITHANJ_LIVE_SUBMIT");
    c
}
fn copy_fixture(to: &Path) -> PathBuf {
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("fixtures/packs/northwind-product-engineer");
    let dst = to.join("packs/northwind-product-engineer");
    std::fs::create_dir_all(&dst).unwrap();
    for e in std::fs::read_dir(src).unwrap() {
        let p = e.unwrap().path();
        std::fs::copy(&p, dst.join(p.file_name().unwrap())).unwrap();
    }
    dst
}
fn run(c: &mut Command) -> (bool, String, String) {
    let o = c.output().unwrap();
    (o.status.success(), String::from_utf8_lossy(&o.stdout).into(), String::from_utf8_lossy(&o.stderr).into())
}

#[test]
fn preview_sign_verify_then_tamper_fails() {
    let d = tempfile::tempdir().unwrap();
    let pack = copy_fixture(d.path());
    let html = d.path().join("preview.html");
    let (ok, _, e) =
        run(bin(d.path()).args(["preview", "--pack-root"]).arg(d.path().join("packs")).arg("--out").arg(&html));
    assert!(ok, "{e}");
    let page = std::fs::read_to_string(&html).unwrap();
    assert!(page.contains("Northwind Robotics"));
    // what the page's Download button writes
    let sha = page.split("\"sha256\":\"").nth(1).unwrap()[..64].to_string();
    let decisions = serde_json::json!({"version":1,"created_at":"2026-10-27T08:15:00+01:00","signature":null,"entries":[{
        "pack_id":"northwind-product-engineer","pack_dir":pack.display().to_string(),"company":"Northwind Robotics",
        "role":"Product Engineer","link":"https://jobs.ashbyhq.com/northwind-fictional/00000000-0000-4000-8000-000000000001",
        "decision":"approve","pack_sha256":sha}]});
    let dec = d.path().join("approvals.json");
    std::fs::write(&dec, decisions.to_string()).unwrap();
    let man = d.path().join("manifest.json");
    let (ok, out, e) = run(bin(d.path()).arg("sign").arg(&dec).arg("--out").arg(&man));
    assert!(ok, "{e}");
    let key = d.path().join(".kanithanj/approval.key");
    assert!(key.is_file());
    let key_hex = hex::encode(std::fs::read(&key).unwrap());
    assert!(!out.contains(&key_hex) && !e.contains(&key_hex), "key printed");
    let (ok, out, e) = run(bin(d.path()).arg("verify-manifest").arg(&man));
    assert!(ok && out.contains("ok"), "{out}{e}");
    // gate: dry-run ok, live refused without env
    let (ok, out, _) = run(bin(d.path()).args(["gate", "--pack"]).arg(&pack).arg("--manifest").arg(&man));
    assert!(ok && out.contains("\"dry-run\""), "{out}");
    let (ok, out, _) = run(bin(d.path()).args(["gate", "--live", "--pack"]).arg(&pack).arg("--manifest").arg(&man));
    assert!(!ok && out.contains("KANITHANJ_LIVE_SUBMIT"), "{out}");
    // kill switch in default location
    std::fs::write(d.path().join(".kanithanj/KILL"), "").unwrap();
    let (ok, out, _) = run(bin(d.path()).args(["gate", "--pack"]).arg(&pack));
    assert!(!ok && out.contains("kill"), "{out}");
    std::fs::remove_file(d.path().join(".kanithanj/KILL")).unwrap();
    // change the pack after approval
    std::fs::write(pack.join("answers.json"), "{}").unwrap();
    let (ok, _, e) = run(bin(d.path()).arg("verify-manifest").arg(&man));
    assert!(!ok && e.contains("changed after approval"), "{e}");
}

#[test]
fn sign_refuses_pack_changed_since_preview() {
    let d = tempfile::tempdir().unwrap();
    let pack = copy_fixture(d.path());
    let dec = d.path().join("approvals.json");
    std::fs::write(&dec, serde_json::json!({"version":1,"created_at":"x","signature":null,"entries":[{"pack_id":"northwind-product-engineer",
        "pack_dir":pack.display().to_string(),"company":"N","role":"R","link":"https://x.test","decision":"approve","pack_sha256":"0".repeat(64)}]}).to_string()).unwrap();
    let (ok, _, e) = run(bin(d.path()).arg("sign").arg(&dec).arg("--out").arg(d.path().join("m.json")));
    assert!(!ok && e.contains("changed since the preview"), "{e}");
}
