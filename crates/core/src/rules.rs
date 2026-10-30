//! Hard-rules lane (det): five exact, explainable rules, then daily cap and same-firm guard. Pure.
use crate::sweep::{title_family, Posting};
use crate::time::parse_ts;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DropReason {
    Ineligible,
    Closed,
    Stale,
    SameFirmReject,
    Duplicate,
    DailyCap,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Drop {
    pub posting_id: String,
    pub reason: DropReason,
    pub detail: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Note {
    pub posting_id: String,
    pub note: String,
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct Outcome {
    pub survivors: Vec<Posting>,
    pub drops: Vec<Drop>,
    pub notes: Vec<Note>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(default)]
pub struct Profile {
    pub max_age_days: i64,
    pub daily_cap: usize,
    pub max_active_per_firm: usize,
    pub reject_window_days: i64,
}

impl Default for Profile {
    fn default() -> Self {
        Profile { max_age_days: 21, daily_cap: 3, max_active_per_firm: 1, reject_window_days: 90 }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct HistoryRow {
    pub firm: String,
    pub title: String,
    /// applied | in_flight | rejected
    pub outcome: String,
    pub at: String,
}

impl HistoryRow {
    fn active(&self) -> bool {
        matches!(self.outcome.as_str(), "applied" | "in_flight")
    }
}

/// Firm identity across sources: "Epidemic Sound" (ledger) == "epidemic-sound" (job index slug).
pub fn firm_key(f: &str) -> String {
    f.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect()
}

pub fn apply_hard_rules(
    posts: &[Posting],
    prof: &Profile,
    hist: &[HistoryRow],
    clock: &str,
) -> Result<Outcome, String> {
    let now = parse_ts(clock)?;
    let mut out = Outcome::default();
    let mut active: BTreeMap<String, usize> = BTreeMap::new();
    for h in hist.iter().filter(|h| h.active()) {
        *active.entry(firm_key(&h.firm)).or_default() += 1;
    }
    let mut ok: Vec<(i64, &Posting)> = vec![];
    for p in posts {
        let (firm, fam) = (firm_key(&p.firm), title_family(&p.title));
        let same = |h: &&HistoryRow| firm_key(&h.firm) == firm && title_family(&h.title) == fam;
        let pubd = p.published_at.as_deref().map(parse_ts).transpose()?;
        let mut rejected = None;
        for h in hist.iter().filter(same).filter(|h| h.outcome == "rejected") {
            if (now - parse_ts(&h.at)?).num_days() <= prof.reject_window_days {
                rejected = Some(h);
                break;
            }
        }
        let drop = if p.work_permit.as_deref() == Some("no") {
            Some((DropReason::Ineligible, format!("work_permit=no for {}", p.country.as_deref().unwrap_or("?"))))
        } else if !p.open {
            Some((DropReason::Closed, "open=false at last sweep".into()))
        } else if pubd.is_none_or(|t| (now - t).num_days() > prof.max_age_days) {
            Some((DropReason::Stale, format!("published_at older than {}d", prof.max_age_days)))
        } else if let Some(h) = rejected {
            let day = h.at.get(..10).unwrap_or(&h.at);
            Some((DropReason::SameFirmReject, format!("rejected {day} within {}d", prof.reject_window_days)))
        } else if hist.iter().filter(same).any(HistoryRow::active) {
            Some((DropReason::Duplicate, "already applied/in flight for firm+title family".into()))
        } else {
            None
        };
        match (drop, pubd) {
            (Some((reason, detail)), _) => out.drops.push(Drop { posting_id: p.posting_id.clone(), reason, detail }),
            (None, Some(t)) => ok.push((t.timestamp(), p)),
            (None, None) => unreachable!("stale rule drops postings without published_at"),
        }
    }
    ok.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.posting_id.cmp(&b.1.posting_id)));
    for (_, p) in ok {
        let firm = firm_key(&p.firm);
        let n = active.entry(firm).or_default();
        let id = p.posting_id.clone();
        if *n >= prof.max_active_per_firm {
            let detail = "same-firm guard: active apply exists".into();
            out.drops.push(Drop { posting_id: id, reason: DropReason::Duplicate, detail });
        } else if out.survivors.len() >= prof.daily_cap {
            out.drops.push(Drop {
                posting_id: id,
                reason: DropReason::DailyCap,
                detail: format!("cap={}", prof.daily_cap),
            });
        } else {
            *n += 1;
            out.survivors.push(p.clone());
        }
    }
    out.notes = out
        .survivors
        .iter()
        .filter(|p| p.work_permit.as_deref() == Some("unknown"))
        .map(|p| Note { posting_id: p.posting_id.clone(), note: "eligibility unknown".into() })
        .collect();
    Ok(out)
}
