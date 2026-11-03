//! Fit loop step: pick and drop the lowest-scored bullet when the CV runs past 2 pages.
//! Score per spec: +2 per bullet tag in the job focus tags, + priority (default 1).
//! Never leaves a role with fewer than one bullet.

use serde_json::Value;

/// Score of one bullet for the given focus tags.
pub fn score(bullet: &Value, focus: &[&str]) -> i64 {
    let tags = bullet["tags"]
        .as_array()
        .map(|t| t.iter().filter_map(Value::as_str).filter(|t| focus.contains(t)).count())
        .unwrap_or(0);
    2 * tags as i64 + bullet["priority"].as_i64().unwrap_or(1)
}

/// Drop the lowest-scored bullet across all roles (ties: the later one).
/// Returns the dropped bullet id, or None when every role is down to one bullet.
pub fn drop_lowest(data: &mut Value, focus: &[&str]) -> Option<String> {
    let roles = data["experience"].as_array_mut()?;
    let mut low: Option<(i64, usize, usize)> = None;
    for (ri, role) in roles.iter().enumerate() {
        let bullets = match role["bullets"].as_array() {
            Some(b) if b.len() > 1 => b,
            _ => continue,
        };
        for (bi, b) in bullets.iter().enumerate() {
            let s = score(b, focus);
            if low.is_none_or(|(ls, _, _)| s <= ls) {
                low = Some((s, ri, bi));
            }
        }
    }
    let (_, ri, bi) = low?;
    let removed = roles[ri]["bullets"].as_array_mut()?.remove(bi);
    removed["id"].as_str().map(str::to_owned)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn cv() -> Value {
        json!({"experience": [
            {"id": "r1", "bullets": [
                {"id": "a", "text": "x", "tags": ["rust"], "priority": 3},
                {"id": "b", "text": "x", "priority": 1}
            ]},
            {"id": "r2", "bullets": [
                {"id": "c", "text": "x", "tags": ["web"], "priority": 1},
                {"id": "d", "text": "x", "priority": 2}
            ]},
            {"id": "r3", "bullets": [{"id": "e", "text": "x"}]}
        ]})
    }

    #[test]
    fn score_adds_two_per_focus_tag_plus_priority() {
        let b = json!({"id": "a", "text": "x", "tags": ["rust", "web", "go"], "priority": 3});
        assert_eq!(score(&b, &["rust", "web"]), 7);
    }

    #[test]
    fn score_defaults_priority_to_one() {
        assert_eq!(score(&json!({"id": "a", "text": "x"}), &[]), 1);
    }

    #[test]
    fn drops_lowest_scored_bullet() {
        let mut d = cv();
        assert_eq!(drop_lowest(&mut d, &["web"]).as_deref(), Some("b"));
        assert_eq!(d["experience"][0]["bullets"].as_array().unwrap().len(), 1);
    }

    #[test]
    fn ties_drop_the_later_bullet() {
        let mut d = cv();
        // no focus: b=1, c=1 tie; c is later
        assert_eq!(drop_lowest(&mut d, &[]).as_deref(), Some("c"));
    }

    #[test]
    fn never_drops_a_roles_last_bullet() {
        let mut d = cv();
        let mut dropped = vec![];
        while let Some(id) = drop_lowest(&mut d, &[]) {
            dropped.push(id);
        }
        assert_eq!(dropped.len(), 2);
        for r in d["experience"].as_array().unwrap() {
            assert_eq!(r["bullets"].as_array().unwrap().len(), 1);
        }
    }
}
