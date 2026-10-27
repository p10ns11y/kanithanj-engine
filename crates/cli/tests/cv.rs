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
fn cv_release_builds_then_reuses_without_phone() {
    let bin = env!("CARGO_BIN_EXE_kanithanj");
    let repo = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let data = repo.join("cv/fixtures/cv.release.json");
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
        assert!(!log.to_lowercase().contains("phone"), "phone in log");
        log
    };
    assert!(go().starts_with("built v1 "));
    let pdf = std::fs::read(out.path().join("v1/cv.pdf")).unwrap();
    assert!(pdf.starts_with(b"%PDF"));
    assert!(go().starts_with("unchanged v1 "));
    assert_eq!(pdf, std::fs::read(out.path().join("v1/cv.pdf")).unwrap());
    let public = std::fs::read_to_string(out.path().join("v1/public.json")).unwrap();
    assert!(!public.contains("\"phone\""));
    assert!(public.contains("Alex Example"));
}

/// No CV may render a phone number: build and release both refuse a record with a phone field
/// (fictional data; refused before typst runs, so no typst needed).
#[test]
fn cv_build_and_release_refuse_a_phone_field() {
    let bin = env!("CARGO_BIN_EXE_kanithanj");
    let repo = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let tmp = tempfile::tempdir().unwrap();
    let mut v: serde_json::Value =
        serde_json::from_slice(&std::fs::read(repo.join("cv/fixtures/cv.release.json")).unwrap()).unwrap();
    assert!(v["person"].get("phone").is_none(), "fixtures carry no phone field");
    v["person"]["phone"] = serde_json::json!("+1 555 0100");
    let data = tmp.path().join("cv.json");
    std::fs::write(&data, serde_json::to_vec(&v).unwrap()).unwrap();
    for args in [
        vec![
            "cv".into(),
            "build".into(),
            "--data".into(),
            data.clone().into_os_string(),
            "--output".into(),
            tmp.path().join("cv.pdf").into_os_string(),
        ],
        vec![
            "cv".into(),
            "release".into(),
            "--data".into(),
            data.clone().into_os_string(),
            "--out".into(),
            tmp.path().join("out").into_os_string(),
        ],
    ] {
        let o = Command::new(bin).current_dir(&repo).args(&args).output().unwrap();
        let log = format!("{}{}", String::from_utf8_lossy(&o.stdout), String::from_utf8_lossy(&o.stderr));
        assert!(!o.status.success() && log.contains("phone field"), "{args:?}: {log}");
        assert!(!log.contains("555 0100"), "value never printed");
    }
    assert!(!tmp.path().join("cv.pdf").exists() && !tmp.path().join("out").exists());
}
