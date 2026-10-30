//! No entry point reaches submit unless the apply CLI holds a signed approval id.
use kanithanj_autoapply::command::{submit_reachable, Command, EntryPoint, SignedApprovalId, ENTRY_POINTS};
use kanithanj_autoapply::manifest::{self, Manifest};
use kanithanj_autoapply::pack::hash_dir;
use std::path::{Path, PathBuf};

fn policy_holds(ep: EntryPoint, approval: Option<&SignedApprovalId>) -> bool {
    let reach = submit_reachable(ep, approval);
    match ep {
        EntryPoint::ApplyCli => reach == approval.is_some(),
        EntryPoint::AppApi
        | EntryPoint::AppMcp
        | EntryPoint::AppAcp
        | EntryPoint::AppCcm
        | EntryPoint::AppVoice
        | EntryPoint::AppCli
        | EntryPoint::Filler => !reach,
    }
}

struct Signed {
    _d: tempfile::TempDir,
    dir: PathBuf,
    manifest: Manifest,
    key: Vec<u8>,
    sha: String,
}

fn signed() -> Signed {
    let d = tempfile::tempdir().unwrap();
    let dir = d.path().join("example-widgets");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(
        dir.join("PACK.md"),
        "# Example Widgets AB - Product Engineer\nApply: https://jobs.example.test/example-widgets/0000-1111\nLocation: Stockholm\n",
    )
    .unwrap();
    let sha = hash_dir(&dir).unwrap();
    let key = b"example-widgets-test-key-32bytes".to_vec();
    let mut manifest = Manifest {
        version: 1,
        created_at: "2026-10-27T08:00:00+01:00".into(),
        entries: vec![manifest::Entry {
            pack_id: "example-widgets".into(),
            pack_dir: dir.display().to_string(),
            company: "Example Widgets AB".into(),
            role: "Product Engineer".into(),
            link: "https://jobs.example.test/example-widgets/0000-1111".into(),
            decision: "approve".into(),
            pack_sha256: sha.clone(),
            audit_verdict: "pass".into(),
            audited_at: Some("2026-10-27T01:00:00+01:00".into()),
            flags_reviewed: false,
        }],
        signature: None,
    };
    manifest::sign(&mut manifest, &key);
    Signed { _d: d, dir, manifest, key, sha }
}

#[test]
fn no_entry_point_reaches_submit_without_approval() {
    assert!(!ENTRY_POINTS.is_empty());
    for ep in ENTRY_POINTS {
        assert!(policy_holds(*ep, None), "{ep:?}");
    }
}

#[test]
fn signed_manifest_opens_only_apply_cli() {
    let s = signed();
    assert_eq!(s.manifest.entries[0].company, "Example Widgets AB");
    let id = SignedApprovalId::from_manifest(&s.manifest, &s.key, "example-widgets").unwrap();
    assert_eq!(id.pack_id(), "example-widgets");
    assert_eq!(id.pack_sha256(), s.sha);
    for ep in ENTRY_POINTS {
        assert!(policy_holds(*ep, Some(&id)), "{ep:?}");
    }
    match Command::Submit(id) {
        Command::Submit(got) => assert_eq!(got.pack_id(), "example-widgets"),
        Command::Preview | Command::Sign | Command::Gate { .. } | Command::Record => {
            panic!("expected submit")
        }
    }
}

#[test]
fn tampered_signature_is_refused() {
    let s = signed();
    let mut tampered = s.manifest.clone();
    let sig = tampered.signature.as_mut().unwrap();
    let last = sig.len() - 1;
    sig.replace_range(last.., if sig.ends_with('a') { "b" } else { "a" });
    let err = SignedApprovalId::from_manifest(&tampered, &s.key, "example-widgets").unwrap_err();
    assert!(err.contains("signature"), "{err}");
}

#[test]
fn unknown_pack_id_is_refused() {
    let s = signed();
    let err = SignedApprovalId::from_manifest(&s.manifest, &s.key, "no-such-pack").unwrap_err();
    assert!(err.contains("not in manifest"), "{err}");
}

#[test]
fn changed_pack_hash_is_refused() {
    let s = signed();
    std::fs::write(s.dir.join("note.txt"), "edited after approval\n").unwrap();
    let err = SignedApprovalId::from_manifest(&s.manifest, &s.key, "example-widgets").unwrap_err();
    assert!(err.contains("changed"), "{err}");
}

#[test]
fn entry_point_match_lists_every_surface() {
    let named = [
        EntryPoint::ApplyCli,
        EntryPoint::AppApi,
        EntryPoint::AppMcp,
        EntryPoint::AppAcp,
        EntryPoint::AppCcm,
        EntryPoint::AppVoice,
        EntryPoint::AppCli,
        EntryPoint::Filler,
    ];
    assert_eq!(ENTRY_POINTS.len(), named.len());
    for ep in named {
        assert!(ENTRY_POINTS.contains(&ep), "{ep:?}");
        assert!(!submit_reachable(ep, None), "{ep:?}");
    }
}

fn repo_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn toml_bin_names(text: &str) -> Vec<String> {
    let mut names = Vec::new();
    let mut in_bin = false;
    for line in text.lines() {
        let t = line.trim();
        if t.starts_with('[') {
            in_bin = t == "[[bin]]";
            continue;
        }
        if in_bin {
            if let Some(name) = assigned(t, "name") {
                names.push(name);
            }
        }
    }
    names
}

fn assigned(line: &str, key: &str) -> Option<String> {
    let rest = line.trim().strip_prefix(key)?.trim_start();
    let rest = rest.strip_prefix('=')?.trim().trim_matches('"');
    if rest.is_empty() {
        None
    } else {
        Some(rest.to_string())
    }
}

fn entry_for_bin(name: &str) -> Option<EntryPoint> {
    match name {
        "kanithanj-apply" => Some(EntryPoint::ApplyCli),
        "kanithanj" => Some(EntryPoint::AppCli),
        _ => None,
    }
}

fn entry_for_script(name: &str) -> Option<EntryPoint> {
    match name {
        // shots and the package test runner both live on the filler surface
        "shots" | "test" => Some(EntryPoint::Filler),
        _ => None,
    }
}

fn check_bins(toml: &str) -> Result<(), String> {
    for name in toml_bin_names(toml) {
        if entry_for_bin(&name).is_none() {
            return Err(format!("unmapped bin `{name}`"));
        }
    }
    Ok(())
}

fn mjs_script_names(json: &str) -> Result<Vec<String>, String> {
    let v: serde_json::Value = serde_json::from_str(json).map_err(|e| e.to_string())?;
    let mut names = Vec::new();
    match v.get("bin") {
        Some(serde_json::Value::String(s)) if s.contains(".mjs") => names.push(stem(s)),
        Some(serde_json::Value::Object(map)) => push_mjs(&mut names, map),
        Some(_) => return Err("package bin must be a string or an object".into()),
        None => {}
    }
    if let Some(serde_json::Value::Object(map)) = v.get("scripts") {
        push_mjs(&mut names, map);
    }
    Ok(names)
}

fn push_mjs(names: &mut Vec<String>, map: &serde_json::Map<String, serde_json::Value>) {
    for (key, val) in map {
        if val.as_str().is_some_and(|cmd| cmd.contains(".mjs")) {
            names.push(key.clone());
        }
    }
}

fn stem(path: &str) -> String {
    Path::new(path).file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_else(|| path.to_string())
}

fn check_mjs(json: &str) -> Result<(), String> {
    for name in mjs_script_names(json)? {
        if entry_for_script(&name).is_none() {
            return Err(format!("unmapped mjs `{name}`"));
        }
    }
    Ok(())
}

#[test]
fn workspace_bins_and_mjs_scripts_map() {
    let root = repo_root();
    let crates = std::fs::read_dir(root.join("crates")).unwrap();
    for ent in crates {
        let cargo = ent.unwrap().path().join("Cargo.toml");
        if cargo.is_file() {
            let text = std::fs::read_to_string(&cargo).unwrap();
            check_bins(&text).unwrap();
        }
    }
    let pkg = std::fs::read_to_string(root.join("surfaces/auto-apply/package.json")).unwrap();
    check_mjs(&pkg).unwrap();
}

#[test]
fn unmapped_bin_and_mjs_fail_the_scan() {
    let err = check_bins("[[bin]]\nname = \"not-a-surface\"\n").unwrap_err();
    assert!(err.contains("not-a-surface"), "{err}");
    let err = check_mjs(r#"{"scripts":{"fresh":"node fresh.mjs"}}"#).unwrap_err();
    assert!(err.contains("fresh"), "{err}");
}
