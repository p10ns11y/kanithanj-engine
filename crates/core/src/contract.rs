use serde_json::Value;
pub const LOOP: [&str; 7] = ["find", "pick", "why", "pack", "apply", "confirm", "followup"];
pub fn validate_event(_e: &Value) -> Result<(), Vec<String>> { todo!() }
pub fn validate_action(_a: &Value) -> Result<(), Vec<String>> { todo!() }
