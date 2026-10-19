use serde_json::Value;
pub struct Session;
impl Session {
    pub fn from_scenario(_s: &Value) -> Result<Self, String> { todo!() }
    pub fn step_item(&mut self, _i: &Value) -> Result<Vec<Value>, String> { todo!() }
    pub fn act(&mut self, _a: &Value, _t: Option<f64>) -> Result<Vec<Value>, String> { todo!() }
    pub fn events(&self) -> &[Value] { todo!() }
    pub fn filled(&self) -> Vec<String> { todo!() }
}
