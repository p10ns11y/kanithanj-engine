use serde_json::Value;
use std::path::Path;
pub struct EventBuilder;
impl EventBuilder {
    pub fn model(self, _m: &str) -> Self { todo!() }
    pub fn system(self, _s: &str) -> Self { todo!() }
    pub fn data(self, _d: Value) -> Self { todo!() }
    pub fn build(self) -> Value { todo!() }
}
pub fn event(_r: &str, _s: &str, _st: &str) -> EventBuilder { todo!() }
pub fn append(_p: &Path, _e: &Value) -> Result<(), String> { todo!() }
pub fn read_run(_p: &Path) -> Result<Vec<Value>, String> { todo!() }
pub fn validate_line(_l: &str) -> Result<Value, String> { todo!() }
