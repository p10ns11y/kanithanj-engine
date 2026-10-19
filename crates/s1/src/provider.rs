use serde_json::Value;
use std::collections::BTreeMap;
#[derive(Debug)]
pub enum S1Error { NotRegistered(String), PendingKey(String), Invalid(String) }
#[derive(Debug, PartialEq)]
pub enum Route { Accept, NeedsUser }
pub enum FieldType { Text, Date, Email, Url, Money, BoolRemote, Phone }
pub struct S1Task;
impl S1Task { pub fn new(_n: &str, _l: &[&str]) -> Self { todo!() } }
pub struct Decision { pub label: Option<String>, pub model: String, pub probs: BTreeMap<String, f64>, pub cost_micro_usd: f64, pub latency_ms: f64 }
pub struct Extracted { pub name: String, pub value: Option<Value>, pub span: Option<(usize, usize)>, pub p_null: f64 }
pub trait S1Provider {
    fn model(&self) -> &str;
    fn decide(&self, t: &S1Task, s: &Value) -> Result<Decision, S1Error>;
    fn extract(&self, t: &str, s: &[(&str, FieldType)]) -> Result<Vec<Extracted>, S1Error>;
}
pub fn get(_n: &str) -> Result<Box<dyn S1Provider>, S1Error> { todo!() }
pub fn route(_d: &Decision, _t: f64) -> Route { todo!() }
