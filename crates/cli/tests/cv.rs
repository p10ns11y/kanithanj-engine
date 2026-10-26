use std::process::Command;

#[test]
fn cv_subcommand_in_help() {
    let bin = env!("CARGO_BIN_EXE_kanithanj");
    let out = Command::new(bin).arg("--help").output().unwrap();
    let text = format!("{}{}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr));
    assert!(text.contains("cv"), "{text}");
}

/// End to end on the committed fictional fixture. Needs typst + python3/jsonschema, so CI runs it in
/// the `cv` job (`--include-ignored`); the plain `rust` job has no typst.
#[test]
#[ignore = "needs typst; run by the cv CI job"]
fn cv_release_builds_then_reuses_and_strips_phone() {
    let bin = env!("CARGO_BIN_EXE_kanithanj");
    let repo = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let data = repo.join("cv/fixtures/cv.release.json");
    let phone: serde_json::Value = serde_json::from_slice(&std::fs::read(&data).unwrap()).unwrap();
    let phone = phone["person"]["phone"].as_str().unwrap().to_string();
    let out = tempfile::tempdir().unwrap();
    let go = || {
        let o = Command::new(bin)
            .current_dir(&repo)
            .args(["cv", "release", "--data"])
            .arg(&data)
            .arg("--out")
            .arg(out.path())
            .output()
            .unwrap();
        let log = format!("{}{}", String::from_utf8_lossy(&o.stdout), String::from_utf8_lossy(&o.stderr));
        assert!(o.status.success(), "{log}");
        assert!(!log.contains(&phone), "phone in log");
        log
    };
    assert!(go().starts_with("built v1 "));
    let pdf = std::fs::read(out.path().join("v1/cv.pdf")).unwrap();
    assert!(pdf.starts_with(b"%PDF"));
    assert!(go().starts_with("unchanged v1 "));
    assert_eq!(pdf, std::fs::read(out.path().join("v1/cv.pdf")).unwrap());
    let public = std::fs::read_to_string(out.path().join("v1/public.json")).unwrap();
    assert!(!public.contains(&phone) && !public.contains("\"phone\""));
    assert!(public.contains("Alex Example"));
}
