use kanithanj_autoapply::ledger::{check_not_duplicate, link_key, Row};
use proptest::prelude::*;

fn row(link: &str, status: &str) -> Row {
    Row {
        company: "Acme".into(),
        role: "Eng".into(),
        link: link.into(),
        apply_url: None,
        status: status.into(),
        submit_time: None,
        cv_version: "v1".into(),
        run_id: None,
    }
}

fn variants(id: &str) -> Vec<String> {
    let link = format!("https://jobs.example.test/acme/{id}");
    vec![link.clone(), format!("{link}/"), format!("{link}/application"), format!("{link}/application/?utm=1#top")]
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(64))]

    #[test]
    fn replaying_a_submitted_link_records_once(id in "[a-z]{1,6}", n in 1usize..8) {
        let forms = variants(&id);
        let mut rows = vec![row(&forms[2], "prepared")];
        let mut writes = 0;
        for i in 0..n {
            if check_not_duplicate(&rows, &forms[i % forms.len()]).is_ok() {
                rows.push(row(&forms[0], "submitted"));
                writes += 1;
            }
        }
        prop_assert_eq!(writes, 1);
        for form in &forms {
            prop_assert!(check_not_duplicate(&rows, form).is_err());
            prop_assert_eq!(link_key(form), link_key(&forms[0]));
        }
    }

    #[test]
    fn a_different_role_is_not_the_same_record(a in "[a-z]{1,4}", b in "[a-z]{1,4}") {
        prop_assume!(a != b);
        let kept = format!("https://jobs.example.test/acme/{a}");
        let other = format!("https://jobs.example.test/acme/{b}");
        let rows = vec![row(&kept, "submitted")];
        let fresh = check_not_duplicate(&rows, &other);
        prop_assert!(fresh.is_ok());
    }
}
