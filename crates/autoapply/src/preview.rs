//! Batch preview page: one self-contained HTML file (no network assets), approve/skip per pack,
//! downloads an unsigned decisions file that `kanithanj-apply sign` turns into a manifest.
use crate::pack::Pack;
use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OrderItem {
    pub n: u32,
    pub company: String,
    pub role: String,
    pub note: String,
}

/// Parse `N. Company, Role (KSP-1) - note` lines from a submit-order markdown file.
pub fn parse_order(md: &str) -> Vec<OrderItem> {
    md.lines()
        .filter(|l| l.contains("(KSP-"))
        .filter_map(|l| {
            let (n, rest) = l.trim().split_once(". ")?;
            let n: u32 = n.parse().ok()?;
            let (head, note) = match rest.split_once(") - ") {
                Some((h, note)) => (format!("{h})"), note.trim().to_string()),
                None => (rest.to_string(), String::new()),
            };
            let (company, role) = head.split_once(", ")?;
            let role = role.rsplit_once(" (KSP-").map(|(r, _)| r).unwrap_or(role).trim().to_string();
            Some(OrderItem { n, company: company.trim().to_string(), role, note })
        })
        .collect()
}

fn words(s: &str) -> Vec<String> {
    s.to_lowercase().split(|c: char| !c.is_alphanumeric()).filter(|w| w.len() > 1).map(String::from).collect()
}

/// Order packs by the submit order; attach the order note as `needs`.
/// Returns (ordered packs, order items with no pack folder).
pub fn apply_order(mut packs: Vec<Pack>, order: &[OrderItem]) -> (Vec<Pack>, Vec<OrderItem>) {
    let mut out = Vec::new();
    let mut missing = Vec::new();
    for o in order {
        let ow = words(&o.role);
        let best = packs
            .iter()
            .enumerate()
            .filter(|(_, p)| p.company.to_lowercase().starts_with(&o.company.to_lowercase()))
            .map(|(i, p)| {
                let mut pw = words(&format!("{} {} {}", p.role, p.id, p.location.as_deref().unwrap_or("")));
                if pw.iter().any(|w| w == "forward") {
                    pw.push("fde".into());
                }
                (i, pw.iter().filter(|w| ow.contains(w)).count())
            })
            .fold(None, |best: Option<(usize, usize)>, x| match best {
                Some(b) if b.1 >= x.1 => Some(b),
                _ => Some(x),
            });
        match best {
            Some((i, _)) => {
                let mut p = packs.remove(i);
                p.needs = Some(o.note.clone()).filter(|n| !n.is_empty());
                out.push(p);
            }
            None => missing.push(o.clone()),
        }
    }
    packs.sort_by(|a, b| a.id.cmp(&b.id));
    out.extend(packs);
    (out, missing)
}

#[derive(Debug, Clone, Serialize)]
pub struct Card {
    #[serde(flatten)]
    pub pack: Pack,
    /// "ready" or a short stop reason from rails / ledger.
    pub rail: String,
    pub rail_ok: bool,
    /// Company audit as read at preview time (Err from the store -> unaudited + audit_error).
    pub audit: crate::audit::Info,
    pub audit_error: Option<String>,
    /// Entry for this pack in a previous approvals manifest (--manifest), if any.
    pub approval: Option<Approval>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Approval {
    pub decision: String,
    pub approved_sha256: String,
    /// The pack's files hash differently now than when approved: the approval is void and the
    /// page refuses Approve for this card.
    pub stale: bool,
}

/// Match a card to its manifest entry (same pack_id and same canonical folder) and compare the
/// freshly computed pack sha256 with the approved one.
pub fn approval_for(p: &Pack, m: &crate::manifest::Manifest) -> Option<Approval> {
    let canon = |d: &std::path::Path| std::fs::canonicalize(d).ok();
    let e =
        m.entries.iter().find(|e| e.pack_id == p.id && canon(std::path::Path::new(&e.pack_dir)) == canon(&p.dir))?;
    Some(Approval {
        decision: e.decision.clone(),
        approved_sha256: e.pack_sha256.clone(),
        stale: e.pack_sha256 != p.sha256,
    })
}

#[derive(Debug, Default, PartialEq, Eq, Serialize)]
pub struct Summary {
    pub total: usize,
    pub approvable: usize,
    pub flag: usize,
    pub block: usize,
    pub unaudited: usize,
    pub stale: usize,
    pub rail_stopped: usize,
    /// Cards whose previous approval no longer matches the pack files.
    pub changed: usize,
}

/// Daily summary: approvable = rails clear and audit pass; flags are counted apart (they need the tick).
pub fn summary(cards: &[Card]) -> Summary {
    use crate::audit::Verdict::*;
    let mut s = Summary { total: cards.len(), ..Default::default() };
    for c in cards {
        match c.audit.verdict {
            Flag => s.flag += 1,
            Block => s.block += 1,
            Unaudited => s.unaudited += 1,
            Stale => s.stale += 1,
            Pass => {}
        }
        let stale = c.approval.as_ref().is_some_and(|a| a.stale);
        if stale {
            s.changed += 1;
        }
        if !c.rail_ok {
            s.rail_stopped += 1;
        } else if c.audit.verdict == Pass && !stale {
            s.approvable += 1;
        }
    }
    s
}

/// Calm one-line chip text for a gate stop (full reason stays in the gate JSON).
pub fn short_rail(stop: &str) -> String {
    match stop.rsplit_once("already has status ") {
        Some((_, st)) => format!("Already {}", st.trim_end_matches(" in the ledger")),
        None => stop.to_string(),
    }
}

const TEMPLATE: &str = include_str!("../assets/preview.html");

pub fn render(cards: &[Card], missing: &[OrderItem], generated_at: &str, audit_store: &str) -> String {
    let data = serde_json::json!({
        "generated_at": generated_at,
        "audit_store": audit_store,
        "cards": cards.iter().map(|c| {
            let mut v = serde_json::to_value(c).expect("card serializes");
            v["dir"] = serde_json::Value::String(c.pack.dir.display().to_string());
            v
        }).collect::<Vec<_>>(),
        "summary": summary(cards),
        "missing": missing.iter().map(|m| format!("{}. {}, {}", m.n, m.company, m.role)).collect::<Vec<_>>(),
    });
    // keep the JSON inert inside <script>: no `<` can close the tag
    let json = data.to_string().replace('<', "\\u003c").replace('>', "\\u003e");
    TEMPLATE.replace("__DATA__", &json)
}

#[cfg(test)]
mod tests {
    use super::*;

    const ORDER: &str = "## A. Answer these once\n1. Phone number: 12 forms REQUIRE it (Acme x2, Beta) - decide\n## B. Order\nStockholm:\n1. Acme Labs, Senior Product Engineer (KSP-1) - needs 1, 5\n2. Beta, Platform Engineer (KSP-2) - ready\n3. Ghost Co, FDE (KSP-3) - ready\nNot a line\n";

    fn packs(root: &std::path::Path) -> Vec<Pack> {
        ["beta", "acme"]
            .iter()
            .zip(["Beta", "Acme Labs"])
            .map(|(id, c)| crate::pack::load(&crate::pack::tests::fixture_pack(root, id, c)).unwrap())
            .collect()
    }

    fn card(v: crate::audit::Verdict, rail_ok: bool) -> Card {
        let d = tempfile::tempdir().unwrap();
        let p = crate::pack::load(&crate::pack::tests::fixture_pack(d.path(), "x", "X")).unwrap();
        Card {
            pack: p,
            rail: "ready".into(),
            rail_ok,
            audit: crate::audit::tests::info(v),
            audit_error: None,
            approval: None,
        }
    }

    #[test]
    fn summary_counts_each_verdict() {
        use crate::audit::Verdict::*;
        let cs = vec![
            card(Pass, true),
            card(Flag, true),
            card(Block, true),
            card(Unaudited, true),
            card(Unaudited, true),
            card(Stale, true),
            card(Pass, false),
        ];
        assert_eq!(
            summary(&cs),
            Summary { total: 7, approvable: 1, flag: 1, block: 1, unaudited: 2, stale: 1, rail_stopped: 1, changed: 0 }
        );
    }

    #[test]
    fn short_rail_drops_url() {
        assert_eq!(
            short_rail("duplicate: https://x.test/a already has status submitted in the ledger"),
            "Already submitted"
        );
        assert_eq!(short_rail("kill switch present"), "kill switch present");
    }

    #[test]
    fn order_lines_parse() {
        let o = parse_order(ORDER);
        assert_eq!(o.len(), 3);
        assert_eq!(
            o[0],
            OrderItem {
                n: 1,
                company: "Acme Labs".into(),
                role: "Senior Product Engineer".into(),
                note: "needs 1, 5".into()
            }
        );
    }

    #[test]
    fn apply_order_sorts_and_reports_missing() {
        let d = tempfile::tempdir().unwrap();
        let (ps, missing) = apply_order(packs(d.path()), &parse_order(ORDER));
        assert_eq!(ps.iter().map(|p| p.id.as_str()).collect::<Vec<_>>(), ["acme", "beta"]);
        assert_eq!(ps[0].needs.as_deref(), Some("needs 1, 5"));
        assert_eq!(missing.len(), 1);
        assert_eq!(missing[0].company, "Ghost Co");
    }

    #[test]
    fn same_company_packs_match_by_slug_and_fde_alias() {
        let d = tempfile::tempdir().unwrap();
        let mk = |id: &str, role: &str| {
            let mut p = crate::pack::load(&crate::pack::tests::fixture_pack(d.path(), id, "Litware")).unwrap();
            p.role = role.into();
            p
        };
        let ps = vec![
            mk("litware-fde-munich", "Forward Deployed Engineer"),
            mk("litware-product-engineer-computer-use", "Product Engineer, Computer Use"),
            mk("litware-fde-london", "Forward Deployed Engineer"),
        ];
        let o = parse_order("22. Litware, FDE Munich (KSP-100) - a\n23. Litware, FDE London (KSP-101) - b\n27. Litware, Product Engineer Computer Use (KSP-109) - c\n");
        let (got, missing) = apply_order(ps, &o);
        assert!(missing.is_empty());
        assert_eq!(
            got.iter().map(|p| p.id.as_str()).collect::<Vec<_>>(),
            ["litware-fde-munich", "litware-fde-london", "litware-product-engineer-computer-use"]
        );
    }

    #[test]
    fn render_is_self_contained_safe_and_phone_free() {
        let d = tempfile::tempdir().unwrap();
        let mut ps = packs(d.path());
        ps[0].company = "Evil </script><b>x".into();
        let cards: Vec<Card> = ps
            .into_iter()
            .map(|p| Card {
                pack: p,
                rail: "ready".into(),
                rail_ok: true,
                audit: crate::audit::tests::info(crate::audit::Verdict::Block),
                audit_error: None,
                approval: None,
            })
            .collect();
        let html = render(&cards, &[], "2026-10-27T08:15:00+01:00", "/audits/company-audits.jsonl");
        assert!(html.starts_with("<!doctype html>"));
        assert!(html.contains("Acme Labs") && html.contains("Download approved manifest"));
        assert!(html.contains("\"verdict\":\"block\""), "audit verdict in page data");
        assert!(html.contains("I reviewed the flags"));
        assert!(!html.contains("</script><b>"), "script breakout");
        for bad in ["<script src", "<link ", "@import", "url(http", "src=\"http"] {
            assert!(!html.contains(bad), "external asset: {bad}");
        }
        assert!(!html.contains("99 999") && !html.contains("999-9999"), "phone leaked");
    }
}
