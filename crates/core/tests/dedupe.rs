use kanithanj_core::dedupe::{judge, parse_confirmations, parse_ledger, Query};

#[test]
fn a_confirmation_blocks_with_its_date_and_source() {
    let confirms = parse_confirmations(
        r#"{"company":"Northwind AB","role":"Senior Backend Engineer","ats":"ashby","received":"2026-11-01","message_id":"msg-synthetic-1"}"#,
    )
    .unwrap();
    let v = judge(&Query {
        company: "northwind",
        role: "Backend Engineer",
        evergreen: false,
        ledger: &[],
        confirmations: &confirms,
    });
    assert_eq!(v.blocks.len(), 1);
    assert_eq!(v.blocks[0].date, "2026-11-01");
    assert_eq!(v.blocks[0].source, "ats-confirmation ashby");
    assert!(v.warnings.iter().any(|w| w.contains("seen before")));
}

#[test]
fn a_submitted_ledger_row_blocks_and_a_prepared_row_only_warns() {
    let ledger = parse_ledger(
        r#"{"company":"Brightlend","role":"Product Engineer","link":"https://jobs.example.test/b/1","status":"prepared","cv_version":"v1"}
{"company":"Northwind","role":"Backend Engineer","link":"https://jobs.example.test/n/1","status":"submitted","submit_time":"2026-10-26T19:00:00+01:00","cv_version":"v1"}"#,
    )
    .unwrap();
    let blocked = judge(&Query {
        company: "Northwind",
        role: "Backend Engineer",
        evergreen: false,
        ledger: &ledger,
        confirmations: &[],
    });
    assert_eq!(blocked.blocks[0].date, "2026-10-26");
    assert_eq!(blocked.blocks[0].source, "ledger");
    let warned = judge(&Query {
        company: "Brightlend",
        role: "Product Engineer",
        evergreen: false,
        ledger: &ledger,
        confirmations: &[],
    });
    assert!(warned.blocks.is_empty());
    assert!(warned.warnings.iter().any(|w| w.contains("seen before") && w.contains("ledger")));
}

#[test]
fn an_evergreen_posting_warns_without_a_prior() {
    let v = judge(&Query { company: "Tidepool", role: "Engineer", evergreen: true, ledger: &[], confirmations: &[] });
    assert!(v.blocks.is_empty());
    assert!(v.warnings.iter().any(|w| w.contains("evergreen")));
}

#[test]
fn a_confirmation_line_with_an_email_or_a_body_is_refused() {
    let err = parse_confirmations(
        r#"{"company":"Northwind","role":"Engineer","ats":"ashby","received":"2026-11-01","message_id":"m","email":"a@example.test"}"#,
    )
    .unwrap_err();
    assert!(err.contains("email"), "{err}");
    let err = parse_confirmations(
        r#"{"company":"Northwind","role":"Engineer","ats":"ashby","received":"2026-11-01","message_id":"m","body":"thanks"}"#,
    )
    .unwrap_err();
    assert!(err.contains("body"), "{err}");
}
