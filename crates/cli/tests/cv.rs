use std::process::Command;

#[test]
fn cv_subcommand_in_help() {
    let bin = env!("CARGO_BIN_EXE_kanithanj");
    let out = Command::new(bin).arg("--help").output().unwrap();
    let text = format!("{}{}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr));
    assert!(text.contains("cv"), "{text}");
}

#[test]
fn cv_release_subcommand_in_help() {
    let bin = env!("CARGO_BIN_EXE_kanithanj");
    let out = Command::new(bin).args(["cv", "--help"]).output().unwrap();
    let text = format!("{}{}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr));
    assert!(text.contains("release"), "{text}");
}
