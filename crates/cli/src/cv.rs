//! CV template build and layout verification (Typst + verify.py).
use std::path::{Path, PathBuf};
use std::process::Command;

pub fn find_cv_root() -> Result<PathBuf, String> {
    if let Ok(p) = std::env::var("KANITHANJ_CV_ROOT") {
        let root = PathBuf::from(p);
        if root.join("schema/cv.schema.json").is_file() {
            return Ok(root);
        }
        return Err(format!("KANITHANJ_CV_ROOT {}: missing schema/cv.schema.json", root.display()));
    }
    let mut dir = std::env::current_dir().map_err(|e| e.to_string())?;
    for _ in 0..12 {
        let cv = dir.join("cv");
        if cv.join("schema/cv.schema.json").is_file() {
            return Ok(cv);
        }
        if !dir.pop() {
            break;
        }
    }
    Err("could not find cv/ (run from repo root or set KANITHANJ_CV_ROOT)".into())
}

fn data_rel(cv_root: &Path, data: &Path) -> Result<String, String> {
    let data = data.canonicalize().map_err(|e| format!("{}: {e}", data.display()))?;
    let root = cv_root.canonicalize().map_err(|e| e.to_string())?;
    let rel = data.strip_prefix(&root).map_err(|_| "data file must live under cv/".to_string())?;
    Ok(rel.to_string_lossy().replace('\\', "/"))
}

fn run(cmd: &mut Command) -> Result<(), String> {
    let out = cmd.output().map_err(|e| e.to_string())?;
    if out.status.success() {
        return Ok(());
    }
    let stderr = String::from_utf8_lossy(&out.stderr);
    let stdout = String::from_utf8_lossy(&out.stdout);
    Err(format!("{}{}", stderr.trim(), if stdout.is_empty() { String::new() } else { format!("\n{stdout}") }))
}

pub fn cmd_build(data: &Path, template: &str, output: &Path, w: &str) -> Result<String, String> {
    let cv_root = find_cv_root()?;
    let typ = cv_root.join("templates").join(template).join("main.typ");
    if !typ.is_file() {
        return Err(format!("unknown template {template}: {}", typ.display()));
    }
    let data_rel = data_rel(&cv_root, data)?;
    let verify_py = cv_root.join("verify/verify.py");
    run(Command::new("python3")
        .arg(&verify_py)
        .arg("--cv-root")
        .arg(&cv_root)
        .arg("--data")
        .arg(data)
        .arg("--validate-schema-only"))?;

    let parent = output.parent().unwrap_or(Path::new("."));
    std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let tmp = parent.join(format!(".kanithanj-cv-{}.pdf", std::process::id()));
    let _ = std::fs::remove_file(&tmp);

    let mut typst = Command::new("typst");
    typst
        .arg("compile")
        .arg(&typ)
        .arg(&tmp)
        .arg("--root")
        .arg(&cv_root)
        .arg("--input")
        .arg(format!("data={data_rel}"))
        .arg("--input")
        .arg(format!("w={w}"))
        .arg("--diagnostic-format")
        .arg("short");
    if let Err(e) = run(&mut typst) {
        let _ = std::fs::remove_file(&tmp);
        return Err(format!("typst compile failed: {e}"));
    }

    let report = parent.join("verify.json");
    if let Err(e) = cmd_verify(&tmp, data, template, &report, w) {
        let _ = std::fs::remove_file(&tmp);
        return Err(e);
    }
    std::fs::rename(&tmp, output).map_err(|e| format!("{}: {e}", output.display()))?;
    Ok(format!("wrote {}\nverify: {}\n", output.display(), report.display()))
}

pub fn cmd_verify(pdf: &Path, data: &Path, template: &str, report: &Path, w: &str) -> Result<(), String> {
    let cv_root = find_cv_root()?;
    let typ = cv_root.join("templates").join(template).join("main.typ");
    let verify_py = cv_root.join("verify/verify.py");
    run(Command::new("python3")
        .arg(&verify_py)
        .arg("--cv-root")
        .arg(&cv_root)
        .arg("--data")
        .arg(data)
        .arg("--typ")
        .arg(&typ)
        .arg("--pdf")
        .arg(pdf)
        .arg("--report")
        .arg(report)
        .arg("--w")
        .arg(w))
    .map_err(|e| format!("cv verify failed: {e}"))
}
