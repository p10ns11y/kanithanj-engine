use crate::sweep::Posting;
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DropReason { Ineligible, Closed, Stale, SameFirmReject, Duplicate, DailyCap }
#[derive(Debug, Clone, PartialEq)]
pub struct Drop { pub posting_id: String, pub reason: DropReason }
#[derive(Debug, Clone, PartialEq)]
pub struct Note { pub note: String }
#[derive(Debug, Clone, PartialEq)]
pub struct Outcome { pub survivors: Vec<Posting>, pub drops: Vec<Drop>, pub notes: Vec<Note> }
#[derive(Debug, Clone, Default)]
pub struct Profile { pub daily_cap: usize }
pub struct HistoryRow { pub firm: String, pub title: String, pub outcome: String, pub at: String }
pub fn apply_hard_rules(_p: &[Posting], _pr: &Profile, _h: &[HistoryRow], _now: &str) -> Result<Outcome, String> { todo!() }
