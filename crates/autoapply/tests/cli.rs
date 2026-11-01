//! End-to-end over the binary with a temp HOME and the fictional fixture pack.
use std::path::{Path, PathBuf};
use std::process::Command;

fn bin(home: &Path) -> Command {
    let mut c = Command::new(env!("CARGO_BIN_EXE_kanithanj-apply"));
    c.env("HOME", home).env_remove("KANITHANJ_LIVE_SUBMIT").env("KANITHANJ_AUDITS", home.join("audits.jsonl"));
    c
}
/// Fictional audit row for the Northwind fixture (no domain line in the pack -> company-name lookup).
fn write_audit(home: &Path, verdict: &str, at: &str) {
    let row = serde_json::json!({"company":"Northwind Robotics","domain":"northwind.example","verdict":verdict,
        "checks":[{"id":"apply_domain","result":verdict,"note":"fixture","sources":["https://northwind.example/careers"]}],
        "audited_at":at,"audited_by":"test"});
    std::fs::write(home.join("audits.jsonl"), format!("{row}\n")).unwrap();
}
fn now_at() -> String {
    chrono::Local::now().fixed_offset().format("%Y-%m-%dT%H:%M:%S%:z").to_string()
}
fn decisions(pack: &Path, sha: &str, verdict: &str, at: &str, reviewed: bool) -> serde_json::Value {
    serde_json::json!({"version":1,"created_at":"2026-10-27T08:15:00+01:00","signature":null,"entries":[{
        "pack_id":"northwind-product-engineer","pack_dir":pack.display().to_string(),"company":"Northwind Robotics",
        "role":"Product Engineer","link":"https://jobs.ashbyhq.com/northwind-fictional/00000000-0000-4000-8000-000000000001",
        "decision":"approve","pack_sha256":sha,"audit_verdict":verdict,"audited_at":at,"flags_reviewed":reviewed}]})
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
/// Temp test key (never the default ~/.kanithanj key) + the TEST-ONLY typed confirmation.
fn test_key(home: &Path) -> PathBuf {
    home.join("test-approval.key")
}
fn signing<'a>(c: &'a mut Command, home: &Path, approvals: usize) -> &'a mut Command {
    c.env("KANITHANJ_TEST_ONLY_CONFIRM", format!("I approve {approvals}")).arg("--key").arg(test_key(home))
}
fn run(c: &mut Command) -> (bool, String, String) {
    let o = c.output().unwrap();
    (o.status.success(), String::from_utf8_lossy(&o.stdout).into(), String::from_utf8_lossy(&o.stderr).into())
}

#[test]
#[cfg_attr(not(feature = "test-only-confirm"), ignore = "signing needs --features test-only-confirm")]
fn preview_sign_verify_then_tamper_fails() {
    let d = tempfile::tempdir().unwrap();
    let pack = copy_fixture(d.path());
    let at = now_at();
    write_audit(d.path(), "pass", &at);
    let html = d.path().join("preview.html");
    let (ok, _, e) =
        run(bin(d.path()).args(["preview", "--pack-root"]).arg(d.path().join("packs")).arg("--out").arg(&html));
    assert!(ok, "{e}");
    let page = std::fs::read_to_string(&html).unwrap();
    assert!(page.contains("Northwind Robotics"));
    // what the page's Download button writes
    let sha = page.split("\"sha256\":\"").nth(1).unwrap()[..67].to_string();
    assert!(sha.starts_with("v2:"), "{sha}");
    let decisions = decisions(&pack, &sha, "pass", &at, false);
    let dec = d.path().join("approvals.json");
    std::fs::write(&dec, decisions.to_string()).unwrap();
    let man = d.path().join("manifest.json");
    let (ok, out, e) = run(signing(bin(d.path()).arg("sign").arg(&dec).arg("--out").arg(&man), d.path(), 1));
    assert!(ok, "{e}");
    let key = test_key(d.path());
    assert!(key.is_file());
    let key_hex = hex::encode(std::fs::read(&key).unwrap());
    assert!(!out.contains(&key_hex) && !e.contains(&key_hex), "key printed");
    let (ok, out, e) = run(bin(d.path()).arg("verify-manifest").arg(&man).arg("--key").arg(&key));
    assert!(ok && out.contains("ok"), "{out}{e}");
    // gate: dry-run ok, live refused without env
    let (ok, out, _) =
        run(bin(d.path()).args(["gate", "--pack"]).arg(&pack).arg("--manifest").arg(&man).arg("--key").arg(&key));
    assert!(ok && out.contains("\"dry-run\""), "{out}");
    let (ok, out, _) = run(bin(d.path())
        .args(["gate", "--live", "--pack"])
        .arg(&pack)
        .arg("--manifest")
        .arg(&man)
        .arg("--key")
        .arg(&key));
    assert!(!ok && out.contains("KANITHANJ_LIVE_SUBMIT"), "{out}");
    // kill switch in default location
    std::fs::create_dir_all(d.path().join(".kanithanj")).unwrap();
    std::fs::write(d.path().join(".kanithanj/KILL"), "").unwrap();
    let (ok, out, _) = run(bin(d.path()).args(["gate", "--pack"]).arg(&pack));
    assert!(!ok && out.contains("kill"), "{out}");
    std::fs::remove_file(d.path().join(".kanithanj/KILL")).unwrap();
    // change the pack after approval
    std::fs::write(pack.join("answers.json"), "{}").unwrap();
    let (ok, _, e) = run(bin(d.path()).arg("verify-manifest").arg(&man).arg("--key").arg(&key));
    assert!(!ok && e.contains("changed after approval"), "{e}");
}

#[test]
fn sign_refuses_pack_changed_since_preview() {
    let d = tempfile::tempdir().unwrap();
    let pack = copy_fixture(d.path());
    write_audit(d.path(), "pass", &now_at());
    let dec = d.path().join("approvals.json");
    std::fs::write(&dec, serde_json::json!({"version":1,"created_at":"x","signature":null,"entries":[{"pack_id":"northwind-product-engineer",
        "pack_dir":pack.display().to_string(),"company":"N","role":"R","link":"https://x.test","decision":"approve","pack_sha256":"0".repeat(64)}]}).to_string()).unwrap();
    let (ok, _, e) = run(bin(d.path()).arg("sign").arg(&dec).arg("--out").arg(d.path().join("m.json")));
    assert!(!ok && e.contains("changed since the preview"), "{e}");
}

fn sign_with(home: &Path, pack: &Path, verdict_claim: &str, at: &str, reviewed: bool) -> (bool, String) {
    let sha = kanithanj_autoapply::pack::hash_dir(pack).unwrap();
    let dec = home.join("approvals.json");
    std::fs::write(&dec, decisions(pack, &sha, verdict_claim, at, reviewed).to_string()).unwrap();
    let (ok, _, e) = run(signing(bin(home).arg("sign").arg(&dec).arg("--out").arg(home.join("m.json")), home, 1));
    (ok, e)
}

#[test]
fn sign_refuses_each_non_approvable_audit() {
    let at = now_at();
    for (store, why) in [("block", "block"), ("flag", "reviewed")] {
        let d = tempfile::tempdir().unwrap();
        let pack = copy_fixture(d.path());
        write_audit(d.path(), store, &at);
        let (ok, e) = sign_with(d.path(), &pack, store, &at, false);
        assert!(!ok && e.contains(why), "{store}: {e}");
    }
    // stale: audited 40 days ago
    let d = tempfile::tempdir().unwrap();
    let pack = copy_fixture(d.path());
    write_audit(d.path(), "pass", "2026-09-01T10:00:00+02:00");
    let (ok, e) = sign_with(d.path(), &pack, "stale", "2026-09-01T10:00:00+02:00", false);
    assert!(!ok && e.contains("stale"), "{e}");
    // unaudited: store exists but has no row for this company
    let d = tempfile::tempdir().unwrap();
    let pack = copy_fixture(d.path());
    std::fs::write(d.path().join("audits.jsonl"), "").unwrap();
    let (ok, e) = sign_with(d.path(), &pack, "unaudited", "", false);
    assert!(!ok && e.contains("unaudited"), "{e}");
    // store missing: fail closed
    let d = tempfile::tempdir().unwrap();
    let pack = copy_fixture(d.path());
    let (ok, e) = sign_with(d.path(), &pack, "pass", &at, false);
    assert!(!ok && e.contains("missing"), "{e}");
}

#[test]
#[cfg_attr(not(feature = "test-only-confirm"), ignore = "signing needs --features test-only-confirm")]
fn flag_with_reviewed_tick_signs() {
    let d = tempfile::tempdir().unwrap();
    let pack = copy_fixture(d.path());
    let at = now_at();
    write_audit(d.path(), "flag", &at);
    let (ok, e) = sign_with(d.path(), &pack, "flag", &at, true);
    assert!(ok, "{e}");
}

#[test]
fn bypass_edited_page_claiming_pass_still_refused_at_sign() {
    // someone edits the HTML to enable Approve and claim pass + reviewed; store says block
    let d = tempfile::tempdir().unwrap();
    let pack = copy_fixture(d.path());
    let at = now_at();
    write_audit(d.path(), "block", &at);
    let (ok, e) = sign_with(d.path(), &pack, "pass", &at, true);
    assert!(!ok && e.contains("block"), "{e}");
}

#[test]
#[cfg_attr(not(feature = "test-only-confirm"), ignore = "signing needs --features test-only-confirm")]
fn gate_rechecks_audit_after_signing() {
    let d = tempfile::tempdir().unwrap();
    let pack = copy_fixture(d.path());
    let at = now_at();
    write_audit(d.path(), "pass", &at);
    let (ok, e) = sign_with(d.path(), &pack, "pass", &at, false);
    assert!(ok, "{e}");
    let m = d.path().join("m.json");
    let (ok, out, _) = run(bin(d.path())
        .args(["gate", "--pack"])
        .arg(&pack)
        .arg("--manifest")
        .arg(&m)
        .arg("--key")
        .arg(test_key(d.path())));
    assert!(ok, "{out}");
    write_audit(d.path(), "block", &now_at());
    let (ok, out, _) = run(bin(d.path())
        .args(["gate", "--pack"])
        .arg(&pack)
        .arg("--manifest")
        .arg(&m)
        .arg("--key")
        .arg(test_key(d.path())));
    assert!(!ok && out.contains("block"), "{out}");
    std::fs::remove_file(d.path().join("audits.jsonl")).unwrap();
    let (ok, out, _) = run(bin(d.path())
        .args(["gate", "--pack"])
        .arg(&pack)
        .arg("--manifest")
        .arg(&m)
        .arg("--key")
        .arg(test_key(d.path())));
    assert!(!ok && out.contains("missing"), "{out}");
}

#[test]
fn gate_and_preview_name_the_audit_store_and_refuse_unconfigured_or_missing() {
    // review follow-up #8: one resolver; no silent fallback to a working-copy-relative store
    let d = tempfile::tempdir().unwrap();
    let pack = copy_fixture(d.path());
    write_audit(d.path(), "pass", &now_at());
    let store = d.path().join("audits.jsonl");
    let (ok, out, _) = run(bin(d.path()).args(["gate", "--pack"]).arg(&pack));
    assert!(ok, "{out}");
    let g: serde_json::Value = serde_json::from_str(out.trim()).unwrap();
    assert_eq!(g["audit_store"], store.display().to_string(), "{out}");
    // nothing configured: refuse, even if an `ensembly` binary would answer
    let stub = d.path().join("ensembly-stub");
    std::fs::write(&stub, "#!/bin/sh\necho '{\"verdict\":\"pass\",\"audited_at\":\"2026-10-27T01:00:00+01:00\"}'\n")
        .unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&stub, std::fs::Permissions::from_mode(0o755)).unwrap();
    }
    let (ok, out, e) = run(bin(d.path())
        .env_remove("KANITHANJ_AUDITS")
        .env("KANITHANJ_ENSEMBLY_BIN", &stub)
        .args(["gate", "--pack"])
        .arg(&pack));
    assert!(!ok && (out + &e).contains("no company audit store configured"), "unconfigured store must fail closed");
    // configured but missing: preview refuses instead of showing every card as unaudited
    let html = d.path().join("p.html");
    let (ok, _, e) = run(bin(d.path())
        .args(["preview", "--pack-root"])
        .arg(d.path().join("packs"))
        .arg("--audits")
        .arg(d.path().join("nope.jsonl"))
        .arg("--out")
        .arg(&html));
    assert!(!ok && e.contains("missing"), "{e}");
    let (ok, out, e) =
        run(bin(d.path()).args(["preview", "--pack-root"]).arg(d.path().join("packs")).arg("--out").arg(&html));
    assert!(ok && out.contains(&store.display().to_string()), "{out}{e}");
    assert!(std::fs::read_to_string(&html).unwrap().contains(&store.display().to_string()), "footer names the store");
}

#[cfg(unix)]
fn ensembly_stub(home: &Path) -> PathBuf {
    use std::os::unix::fs::PermissionsExt;
    let p = home.join("ensembly-stub");
    // records its argv (one line) so the test can see that an append happened
    std::fs::write(&p, format!("#!/bin/sh\necho \"$*\" >> {}\necho appended\n", home.join("appends.log").display()))
        .unwrap();
    std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o755)).unwrap();
    p
}

#[cfg(unix)]
#[test]
#[cfg_attr(not(feature = "test-only-confirm"), ignore = "signing needs --features test-only-confirm")]
fn record_appends_after_submit_even_if_kill_or_audit_changed_but_needs_signed_approval() {
    // review #6: the form is already sent; record must not re-run the live gate
    let d = tempfile::tempdir().unwrap();
    let pack = copy_fixture(d.path());
    let at = now_at();
    write_audit(d.path(), "pass", &at);
    let (ok, e) = sign_with(d.path(), &pack, "pass", &at, false);
    assert!(ok, "{e}");
    let ledger = d.path().join("ledger.jsonl");
    std::fs::write(&ledger, "").unwrap();
    std::fs::create_dir_all(d.path().join(".kanithanj")).unwrap();
    std::fs::write(d.path().join(".kanithanj/KILL"), "").unwrap();
    write_audit(d.path(), "block", &now_at());
    let stub = ensembly_stub(d.path());
    let rec = |m: &Path| {
        run(bin(d.path())
            .env_remove("KANITHANJ_AUDITS")
            .args(["record", "--pack"])
            .arg(&pack)
            .arg("--ledger")
            .arg(&ledger)
            .arg("--manifest")
            .arg(m)
            .arg("--key")
            .arg(test_key(d.path()))
            .arg("--submit-time")
            .arg(now_at())
            .arg("--ensembly-bin")
            .arg(&stub))
    };
    let (ok, out, e) = rec(&d.path().join("m.json"));
    assert!(ok && out.contains("appended"), "{out}{e}");
    assert_eq!(std::fs::read_to_string(d.path().join("appends.log")).unwrap().lines().count(), 1);
    // an edited (unsigned) manifest is still refused
    let mut m: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(d.path().join("m.json")).unwrap()).unwrap();
    m["entries"][0]["role"] = "Edited".into();
    let bad = d.path().join("bad.json");
    std::fs::write(&bad, m.to_string()).unwrap();
    let (ok, _, e) = rec(&bad);
    assert!(!ok && e.contains("signature"), "{e}");
}

#[test]
fn sign_refuses_without_a_tty() {
    // review #3: stdin is a pipe here, as for any script or agent
    let d = tempfile::tempdir().unwrap();
    let pack = copy_fixture(d.path());
    let at = now_at();
    write_audit(d.path(), "pass", &at);
    let sha = kanithanj_autoapply::pack::hash_dir(&pack).unwrap();
    let dec = d.path().join("approvals.json");
    std::fs::write(&dec, decisions(&pack, &sha, "pass", &at, false).to_string()).unwrap();
    let (ok, _, e) = run(bin(d.path())
        .env_remove("KANITHANJ_TEST_ONLY_CONFIRM")
        .stdin(std::process::Stdio::piped())
        .arg("sign")
        .arg(&dec)
        .arg("--out")
        .arg(d.path().join("m.json")));
    assert!(!ok && e.contains("TTY"), "{e}");
    assert!(!d.path().join("m.json").exists() && !d.path().join(".kanithanj/approval.key").exists());
}

#[cfg(feature = "test-only-confirm")]
#[test]
fn test_only_confirmation_never_signs_with_the_default_key() {
    let d = tempfile::tempdir().unwrap();
    let pack = copy_fixture(d.path());
    let at = now_at();
    write_audit(d.path(), "pass", &at);
    let sha = kanithanj_autoapply::pack::hash_dir(&pack).unwrap();
    let dec = d.path().join("approvals.json");
    std::fs::write(&dec, decisions(&pack, &sha, "pass", &at, false).to_string()).unwrap();
    let (ok, _, e) = run(bin(d.path())
        .env("KANITHANJ_TEST_ONLY_CONFIRM", "I approve 1")
        .arg("sign")
        .arg(&dec)
        .arg("--out")
        .arg(d.path().join("m.json")));
    assert!(!ok && e.contains("never the real key"), "{e}");
    // wrong phrase with a test key: nothing signed
    let (ok, _, e) = run(bin(d.path())
        .env("KANITHANJ_TEST_ONLY_CONFIRM", "yes")
        .arg("sign")
        .arg(&dec)
        .arg("--key")
        .arg(test_key(d.path()))
        .arg("--out")
        .arg(d.path().join("m.json")));
    assert!(!ok && e.contains("did not match") && !d.path().join("m.json").exists(), "{e}");
}

#[test]
fn submit_lock_is_exclusive_and_live_gate_needs_it() {
    // review #5: one live run at a time per ledger, from gate through click to record
    let d = tempfile::tempdir().unwrap();
    let ledger = d.path().join("ledger.jsonl");
    std::fs::write(&ledger, "").unwrap();
    let lock = |c: &mut Command| run(c.args(["lock", "acquire", "--ledger"]).arg(&ledger));
    let (ok, token, e) = lock(&mut bin(d.path()));
    assert!(ok && token.trim().len() == 32, "{token}{e}");
    let (ok, _, e) = lock(&mut bin(d.path()));
    assert!(!ok && e.contains("locked"), "second run must not get the lock: {e}");
    let pack = copy_fixture(d.path());
    write_audit(d.path(), "pass", &now_at());
    let gate = |tok: &str| {
        run(bin(d.path())
            .env("KANITHANJ_LIVE_SUBMIT", "1")
            .args(["gate", "--live", "--pack"])
            .arg(&pack)
            .arg("--ledger")
            .arg(&ledger)
            .args(["--lock-token", tok]))
    };
    let (_, out, _) = gate("0".repeat(32).as_str());
    assert!(out.contains("submit lock"), "{out}");
    let (_, out, _) = gate(token.trim());
    assert!(!out.contains("submit lock"), "{out}");
    let rel = |tok: &str| run(bin(d.path()).args(["lock", "release", "--ledger"]).arg(&ledger).args(["--token", tok]));
    assert!(!rel("x").0, "wrong token must not release");
    assert!(rel(token.trim()).0);
    assert!(lock(&mut bin(d.path())).0, "free again after release");
}

#[test]
fn preview_recomputes_pack_hash_and_marks_changed_approvals_stale() {
    // follow-up #9: PACK.md changes after the manifest -> the card is stale and not approvable
    let d = tempfile::tempdir().unwrap();
    let pack = copy_fixture(d.path());
    let at = now_at();
    write_audit(d.path(), "pass", &at);
    let old = kanithanj_autoapply::pack::hash_dir(&pack).unwrap();
    let man = d.path().join("approvals.json");
    std::fs::write(&man, decisions(&pack, &old, "pass", &at, false).to_string()).unwrap();
    let html = d.path().join("p.html");
    let preview = || {
        run(bin(d.path())
            .args(["preview", "--pack-root"])
            .arg(d.path().join("packs"))
            .arg("--manifest")
            .arg(&man)
            .arg("--out")
            .arg(&html))
    };
    let card = || {
        let page = std::fs::read_to_string(&html).unwrap();
        let json = page.split("id=\"data\">").nth(1).unwrap().split("</script>").next().unwrap();
        let v: serde_json::Value = serde_json::from_str(json).unwrap();
        v["cards"][0].clone()
    };
    let (ok, _, e) = preview();
    assert!(ok, "{e}");
    assert_eq!(card()["approval"]["stale"], false, "{}", card());
    let md = std::fs::read_to_string(pack.join("PACK.md")).unwrap();
    std::fs::write(
        pack.join("PACK.md"),
        md.replace("00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"),
    )
    .unwrap();
    let (ok, out, e) = preview();
    assert!(ok, "{e}");
    let c = card();
    assert_ne!(c["sha256"], old.as_str(), "hash recomputed from the folder");
    assert_eq!(c["approval"]["stale"], true, "{c}");
    assert_eq!(c["approval"]["approved_sha256"], old.as_str());
    assert!(out.contains("(0 approvable") && out.contains("1 changed since approval"), "{out}");
    assert!(std::fs::read_to_string(&html).unwrap().contains("c.approval && c.approval.stale"), "page refuses approve");
}

#[test]
fn add_domain_lines_dry_run_then_write_then_idempotent() {
    let d = tempfile::tempdir().unwrap();
    let pack = copy_fixture(d.path());
    std::fs::write(
        d.path().join("audits.jsonl"),
        r#"{"company":"Northwind Robotics","domain":"northwind.example","apply_url":"https://jobs.ashbyhq.com/northwind-fictional/00000000-0000-4000-8000-000000000001/application","verdict":"pass","checks":[],"audited_at":"2026-10-27T01:00:00+01:00","audited_by":"t"}
"#,
    )
    .unwrap();
    let before = std::fs::read(pack.join("PACK.md")).unwrap();
    let go = |extra: &[&str]| {
        run(bin(d.path()).args(["add-domain-lines", "--pack-root"]).arg(d.path().join("packs")).args(extra))
    };
    let (ok, out, e) = go(&[]);
    assert!(ok && out.contains("\"added\"") && out.contains("northwind.example"), "{out}{e}");
    assert_eq!(std::fs::read(pack.join("PACK.md")).unwrap(), before, "dry run writes nothing");
    let bk = d.path().join("bk");
    let (ok, out, e) = go(&["--write", "--backup", bk.to_str().unwrap()]);
    assert!(ok && out.contains("\"added\""), "{out}{e}");
    let (ok, out, _) = go(&["--write", "--backup", bk.to_str().unwrap()]);
    assert!(ok && out.contains("\"already\""), "{out}");
}

#[test]
fn refuses_to_run_without_home() {
    // review #20: with HOME unset the kill file path became relative to the working directory
    let d = tempfile::tempdir().unwrap();
    let pack = copy_fixture(d.path());
    write_audit(d.path(), "pass", &now_at());
    let (ok, out, e) = run(bin(d.path()).env_remove("HOME").args(["gate", "--pack"]).arg(&pack));
    assert!(!ok && e.contains("HOME"), "{out}{e}");
}

#[cfg(unix)]
#[test]
fn lock_cannot_be_doubled_through_a_symlinked_or_hard_linked_ledger() {
    // re-review N2: <ledger>.lock was built from the unresolved path
    let d = tempfile::tempdir().unwrap();
    let ledger = d.path().join("ledger.jsonl");
    std::fs::write(&ledger, "").unwrap();
    let acq = |l: &Path| run(bin(d.path()).args(["lock", "acquire", "--ledger"]).arg(l));
    assert!(acq(&ledger).0);
    let alias = d.path().join("alias.jsonl");
    std::os::unix::fs::symlink(&ledger, &alias).unwrap();
    let (ok, _, e) = acq(&alias);
    assert!(!ok && e.contains("symlink"), "{e}");
    let hard = d.path().join("hard.jsonl");
    std::fs::hard_link(&ledger, &hard).unwrap();
    let (ok, _, e) = acq(&hard);
    assert!(!ok && e.contains("hard link"), "{e}");
}

#[cfg(unix)]
#[test]
#[cfg_attr(not(feature = "test-only-confirm"), ignore = "signing needs --features test-only-confirm")]
fn record_takes_the_lock_and_refuses_a_second_row_for_the_same_posting() {
    // re-review N6
    use std::os::unix::fs::PermissionsExt;
    let d = tempfile::tempdir().unwrap();
    let pack = copy_fixture(d.path());
    let at = now_at();
    write_audit(d.path(), "pass", &at);
    assert!(sign_with(d.path(), &pack, "pass", &at, false).0);
    let ledger = d.path().join("ledger.jsonl");
    std::fs::write(&ledger, "").unwrap();
    // fictional stand-in for `ensembly apps --ledger L append`: appends one submitted row
    let stub = d.path().join("ens");
    std::fs::write(&stub, "#!/bin/sh\nL=\"$3\"\nprintf '%s\\n' '{\"company\":\"Northwind Robotics\",\"role\":\"Product Engineer\",\"link\":\"https://jobs.ashbyhq.com/northwind-fictional/00000000-0000-4000-8000-000000000001\",\"status\":\"submitted\",\"submit_time\":\"2026-10-27T10:00:00+01:00\",\"cv_version\":\"v1\"}' >> \"$L\"\necho appended\n").unwrap();
    std::fs::set_permissions(&stub, std::fs::Permissions::from_mode(0o755)).unwrap();
    let rec = |tok: Option<&str>| {
        let mut c = bin(d.path());
        c.args(["record", "--pack"])
            .arg(&pack)
            .arg("--ledger")
            .arg(&ledger)
            .arg("--manifest")
            .arg(d.path().join("m.json"));
        c.arg("--key").arg(test_key(d.path())).arg("--submit-time").arg(now_at()).arg("--ensembly-bin").arg(&stub);
        if let Some(t) = tok {
            c.args(["--lock-token", t]);
        }
        run(&mut c)
    };
    // someone else holds the lock: refuse without its token
    let (_, tok, _) = run(bin(d.path()).args(["lock", "acquire", "--ledger"]).arg(&ledger));
    let (ok, _, e) = rec(None);
    assert!(!ok && e.contains("lock"), "{e}");
    let (ok, out, e) = rec(Some(tok.trim()));
    assert!(ok && out.contains("appended"), "{out}{e}");
    assert!(run(bin(d.path()).args(["lock", "release", "--ledger"]).arg(&ledger).args(["--token", tok.trim()])).0);
    // no lock held: record takes and frees it itself; a second row for the posting is refused
    let (ok, _, e) = rec(None);
    assert!(!ok && e.contains("already recorded"), "{e}");
    assert_eq!(std::fs::read_to_string(&ledger).unwrap().lines().count(), 1);
    assert!(!d.path().join("ledger.jsonl.lock").exists(), "record released its own lock");
}
