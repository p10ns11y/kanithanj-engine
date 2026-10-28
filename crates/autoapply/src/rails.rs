//! Pure submission rails: 30/day, 8/hour, 3 per company per week, kill switch.
use chrono::{DateTime, Duration, FixedOffset};

pub const MAX_PER_DAY: usize = 30;
pub const MAX_PER_HOUR: usize = 8;
pub const MAX_PER_COMPANY_PER_WEEK: usize = 3;

/// One past submission: company + when it was sent (Stockholm offset).
#[derive(Debug, Clone)]
pub struct Sent {
    pub company: String,
    pub at: DateTime<FixedOffset>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Verdict {
    Pass,
    Stop(String),
}

/// Decide whether one more submission for `company` may happen at `now`.
/// Day = calendar date in `now`'s offset (Stockholm); hour and week are rolling windows.
pub fn check(sent: &[Sent], company: &str, now: DateTime<FixedOffset>, killed: bool) -> Verdict {
    if killed {
        return Verdict::Stop("kill switch present: all submissions halted".into());
    }
    let today = now.date_naive();
    let day = sent.iter().filter(|s| s.at.with_timezone(now.offset()).date_naive() == today && s.at <= now).count();
    if day >= MAX_PER_DAY {
        return Verdict::Stop(format!("{day} sent today: cap {MAX_PER_DAY}/day reached"));
    }
    let hour = sent.iter().filter(|s| s.at <= now && now - s.at < Duration::hours(1)).count();
    if hour >= MAX_PER_HOUR {
        return Verdict::Stop(format!("{hour} sent in the last hour: cap {MAX_PER_HOUR}/hour reached"));
    }
    let key = norm(company);
    let week = sent.iter().filter(|s| norm(&s.company) == key && s.at <= now && now - s.at < Duration::days(7)).count();
    if week >= MAX_PER_COMPANY_PER_WEEK {
        return Verdict::Stop(format!(
            "{week} sent to {company} in 7 days: cap {MAX_PER_COMPANY_PER_WEEK}/company/week reached"
        ));
    }
    Verdict::Pass
}

pub fn norm(company: &str) -> String {
    company.trim().to_lowercase()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn t(s: &str) -> DateTime<FixedOffset> {
        DateTime::parse_from_rfc3339(s).unwrap()
    }
    fn sent(company: &str, at: &str) -> Sent {
        Sent { company: company.into(), at: t(at) }
    }
    const NOW: &str = "2026-10-27T15:00:00+01:00";

    #[test]
    fn empty_history_passes() {
        assert_eq!(check(&[], "Acme", t(NOW), false), Verdict::Pass);
    }

    #[test]
    fn kill_switch_stops_everything() {
        let v = check(&[], "Acme", t(NOW), true);
        assert!(matches!(v, Verdict::Stop(ref m) if m.contains("kill")), "{v:?}");
    }

    #[test]
    fn eighth_in_hour_ok_ninth_stopped() {
        let h: Vec<Sent> =
            (0..7).map(|i| sent(&format!("C{i}"), &format!("2026-10-27T14:{:02}:00+01:00", 10 + i))).collect();
        assert_eq!(check(&h, "New", t(NOW), false), Verdict::Pass);
        let mut h8 = h.clone();
        h8.push(sent("C7", "2026-10-27T14:30:00+01:00"));
        assert!(matches!(check(&h8, "New", t(NOW), false), Verdict::Stop(ref m) if m.contains("8/hour")));
    }

    #[test]
    fn hour_window_is_rolling() {
        let h: Vec<Sent> =
            (0..8).map(|i| sent(&format!("C{i}"), &format!("2026-10-27T13:{:02}:00+01:00", 10 + i))).collect();
        assert_eq!(check(&h, "New", t(NOW), false), Verdict::Pass);
    }

    #[test]
    fn thirty_per_stockholm_day() {
        let h: Vec<Sent> = (0..30)
            .map(|i| sent(&format!("C{i}"), &format!("2026-10-27T{:02}:{:02}:00+01:00", 1 + i / 4, (i % 4) * 10)))
            .collect();
        assert!(matches!(check(&h, "New", t(NOW), false), Verdict::Stop(ref m) if m.contains("30/day")));
        // yesterday's 30 do not count today
        let y: Vec<Sent> = (0..30)
            .map(|i| sent(&format!("C{i}"), &format!("2026-10-26T{:02}:{:02}:00+01:00", 1 + i / 4, (i % 4) * 10)))
            .collect();
        assert_eq!(check(&y, "New", t(NOW), false), Verdict::Pass);
    }

    #[test]
    fn three_per_company_per_rolling_week_case_insensitive() {
        let h = vec![
            sent("Acme", "2026-10-21T10:00:00+02:00"),
            sent("acme", "2026-10-24T10:00:00+02:00"),
            sent("ACME ", "2026-10-26T10:00:00+01:00"),
        ];
        assert!(matches!(check(&h, "Acme", t(NOW), false), Verdict::Stop(ref m) if m.contains("3/company/week")));
        assert_eq!(check(&h, "Other", t(NOW), false), Verdict::Pass);
        let old = vec![
            sent("Acme", "2026-10-19T10:00:00+02:00"),
            sent("Acme", "2026-10-24T10:00:00+02:00"),
            sent("Acme", "2026-10-26T10:00:00+01:00"),
        ];
        assert_eq!(check(&old, "Acme", t(NOW), false), Verdict::Pass);
    }
}
