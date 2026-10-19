use serde::{Deserialize, Serialize};
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Posting { pub synthetic: bool, pub gold_eligibility: String }
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DecideRow { pub provider: String, pub status: String, pub accuracy: Option<f64>, pub ece: Option<f64>, pub p50_latency_ms: Option<f64>, pub cost_usd_per_50: Option<f64> }
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExtractRow { pub provider: String, pub status: String, pub field_f1: Option<f64>, pub empty_when_absent: Option<f64> }
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Scoreboard { pub extract: Vec<ExtractRow>, pub decide: Vec<DecideRow> }
pub fn generate() -> Vec<Posting> { todo!() }
pub fn scoreboard(_p: &[Posting]) -> Scoreboard { todo!() }
pub fn check(_a: &Scoreboard, _b: &Scoreboard) -> Result<(), String> { todo!() }
pub fn ece(_x: &[(f64, bool)]) -> f64 { todo!() }
pub fn f1(_tp: usize, _fp: usize, _fn_: usize) -> f64 { todo!() }
