use std::fs;
use std::path::Path;

fn k(home: &Path, args: &[&str]) -> Result<String, String> {
    let mut a = vec!["kanithanj", "--home", home.to_str().unwrap(), "--now", "2026-10-23T12:00:00+00:00"];
    a.extend_from_slice(args);
    kanithanj_cli::run(&a)
}

fn confirmations(dir: &Path) -> String {
    let p = dir.join("confirmations.jsonl");
    fs::write(
        &p,
        r#"{"company":"Acme Synthetic","role":"Full-Stack Engineer","ats":"ashby","received":"2026-11-01","message_id":"msg-synthetic-1"}
"#,
    )
    .unwrap();
    p.to_str().unwrap().to_string()
}

#[test]
fn check_dedupe_blocks_on_a_confirmation_and_force_records_the_reason() {
    let d = tempfile::tempdir().unwrap();
    let conf = confirmations(d.path());
    let err = k(
        d.path(),
        &[
            "check",
            "--dedupe",
            "--company",
            "Acme Synthetic AB",
            "--role",
            "Senior Full-Stack Engineer",
            "--confirmations",
            &conf,
        ],
    )
    .unwrap_err();
    assert!(
        err.contains(
            "dedupe block: Acme Synthetic AB / Senior Full-Stack Engineer on 2026-11-01 from ats-confirmation ashby"
        ),
        "{err}"
    );
    let forced = k(
        d.path(),
        &[
            "check",
            "--dedupe",
            "--company",
            "Acme Synthetic",
            "--role",
            "Full-Stack Engineer",
            "--confirmations",
            &conf,
            "--force",
            "--reason",
            "the earlier application was a different team",
        ],
    )
    .unwrap();
    assert!(forced.contains("dedupe force recorded: the earlier application was a different team"), "{forced}");
    let recorded = fs::read_to_string(d.path().join("dedupe-force.jsonl")).unwrap();
    assert!(recorded.contains("different team"), "{recorded}");
    assert!(!recorded.contains('@'), "{recorded}");
    let missing = k(
        d.path(),
        &[
            "check",
            "--dedupe",
            "--company",
            "Acme Synthetic",
            "--role",
            "Full-Stack Engineer",
            "--confirmations",
            &conf,
            "--force",
        ],
    )
    .unwrap_err();
    assert!(missing.contains("--force needs a reason"), "{missing}");
}

#[test]
fn today_and_pack_stop_on_a_prior_application() {
    let d = tempfile::tempdir().unwrap();
    let h = d.path();
    let posts = h.join("postings.json");
    fs::write(
        &posts,
        r#"[
          {"url":"https://jobs.example.test/acme/1","title":"Full-Stack Engineer","company":"Acme Synthetic","location":"Stockholm","posted":"2026-10-20"},
          {"url":"https://jobs.example.test/tide/2","title":"Platform Engineer","company":"Tidepool","location":"Remote","posted":"2026-10-22","evergreen":true}
        ]"#,
    )
    .unwrap();
    let prof = h.join("profile.json");
    fs::write(&prof, r#"{"max_age_days":21,"daily_cap":3,"max_active_per_firm":1,"reject_window_days":90}"#).unwrap();
    let conf = confirmations(h);
    let today = k(
        h,
        &[
            "today",
            "--run",
            "run-dedupe",
            "--profile",
            prof.to_str().unwrap(),
            "--postings",
            posts.to_str().unwrap(),
            "--confirmations",
            &conf,
        ],
    )
    .unwrap();
    assert!(
        today.contains("dedupe block: Acme Synthetic / Full-Stack Engineer on 2026-11-01 from ats-confirmation ashby"),
        "{today}"
    );
    assert!(today.contains("dedupe warning: evergreen"), "{today}");
    assert!(!today.lines().any(|l| l.contains("Acme Synthetic —")), "{today}");
    let id = today.lines().find(|l| l.contains("Tidepool —")).unwrap().split_whitespace().next().unwrap().to_string();
    k(h, &["approve", "--run", "run-dedupe", "--id", &id]).unwrap();
    k(h, &["pack", "--run", "run-dedupe", "--confirmations", &conf]).unwrap();
    assert!(h.join("packs/run-dedupe/PACK.md").is_file());

    let blocked_home = tempfile::tempdir().unwrap();
    let bh = blocked_home.path();
    fs::copy(&posts, bh.join("postings.json")).unwrap();
    fs::copy(&prof, bh.join("profile.json")).unwrap();
    let conf2 = confirmations(bh);
    let listed = k(
        bh,
        &[
            "today",
            "--run",
            "run-block",
            "--profile",
            bh.join("profile.json").to_str().unwrap(),
            "--postings",
            bh.join("postings.json").to_str().unwrap(),
        ],
    )
    .unwrap();
    let acme =
        listed.lines().find(|l| l.contains("Acme Synthetic —")).unwrap().split_whitespace().next().unwrap().to_string();
    k(bh, &["approve", "--run", "run-block", "--id", &acme]).unwrap();
    let err = k(bh, &["pack", "--run", "run-block", "--confirmations", &conf2]).unwrap_err();
    assert!(err.contains("on 2026-11-01 from ats-confirmation ashby"), "{err}");
    assert!(!bh.join("packs/run-block/PACK.md").exists());
    let ok = k(
        bh,
        &["pack", "--run", "run-block", "--confirmations", &conf2, "--force", "--reason", "reposted under a new team"],
    )
    .unwrap();
    assert!(ok.contains("dedupe force recorded: reposted under a new team"), "{ok}");
    assert!(bh.join("packs/run-block/PACK.md").is_file());
    let recorded = fs::read_to_string(bh.join("dedupe-force.jsonl")).unwrap();
    assert!(recorded.contains("reposted under a new team"), "{recorded}");
}
