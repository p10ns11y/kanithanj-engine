use std::path::Path;
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Posting { pub posting_id: String, pub firm: String, pub title: String, pub source: String, pub open: bool, pub work_permit: Option<String>, pub published_at: Option<String> }
#[derive(Debug, Clone, PartialEq)]
pub struct Dropped { pub reason: String }
#[derive(Debug, Clone, PartialEq)]
pub struct Swept { pub accepted: Vec<Posting>, pub dropped: Vec<Dropped> }
pub fn normalise_url(_u: &str) -> String { todo!() }
pub fn title_family(_t: &str) -> String { todo!() }
pub fn sweep_config(_p: &Path, _now: &str) -> Result<Swept, String> { todo!() }
