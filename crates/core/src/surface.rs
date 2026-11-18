//! One fit score and one freshness rule for the CLI, MCP and the web.
//!
//! The score is `text_fit` (0–100, title-only cap included). Freshness is the
//! calendar age in days. A posting the source API still lists is live: age
//! does not hide it.
use crate::select::text_fit::{self, FitContext};
use chrono::NaiveDate;
use serde::{Deserialize, Serialize};

/// What every surface reports for one posting.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SurfaceFit {
    /// 0–100 from text_fit. `None` when the text names nothing scoreable: every surface reports that absence, not a substitute number.
    pub score: Option<f64>,
    /// Whole calendar days from `published_at` to `now`. `None` when the source gave no date.
    pub freshness_days: Option<i64>,
    /// The source still lists the posting. Listed beats age.
    pub live: bool,
}

/// Inputs the three surfaces must pass through unchanged.
pub struct SurfaceInput<'a> {
    pub title: &'a str,
    pub description: Option<&'a str>,
    pub published_at: Option<&'a str>,
    pub listed: bool,
    pub now: &'a str,
    /// Public skill graph JSONL. The same text on every surface.
    pub profile: Option<&'a str>,
    /// Claims markdown. The same text on every surface.
    pub claims: Option<&'a str>,
}

/// Fit score and freshness for one posting. CLI, MCP and web all call this.
pub fn assess(i: &SurfaceInput<'_>) -> Result<SurfaceFit, String> {
    let weights = text_fit::default_weights();
    let fit = text_fit::compute_with(i.title, i.description, i.profile, i.claims, &weights, &FitContext::default())?;
    Ok(SurfaceFit { score: fit.score, freshness_days: freshness_days(i.published_at, i.now), live: i.listed })
}

/// Calendar days from the posting date to `now`. Both may be `YYYY-MM-DD` or a longer timestamp; the first ten characters are the date.
pub fn freshness_days(published_at: Option<&str>, now: &str) -> Option<i64> {
    let day = |s: &str| NaiveDate::parse_from_str(s.get(..10)?, "%Y-%m-%d").ok();
    Some((day(now)? - day(published_at?)?).num_days())
}

/// A posting the source API still lists is live, whatever its age.
pub fn listed_is_live(listed: bool) -> bool {
    listed
}
