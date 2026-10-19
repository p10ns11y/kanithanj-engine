#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Effect { Reversible, ToEmployer, Advisory, Irreversible }
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Lane { S1Acts, S1Suggests, EscalateS2, Human }
#[derive(Debug, Clone, Copy)]
pub struct Thresholds { pub accept_hi: f64, pub accept_lo: f64 }
#[derive(Debug, Clone)]
pub struct FieldMatch { pub field: String, pub label: String, pub value: Option<String>, pub p: f64, pub effect: Effect }
pub struct FillPlan { pub filled: Vec<FieldMatch>, pub escalate: Vec<FieldMatch>, pub human: Vec<FieldMatch> }
#[derive(Default)]
pub struct FillLedger;
impl FillLedger {
    pub fn fill(&mut self, _f: &str, _prev: Option<String>, _v: String) -> Result<(), String> { todo!() }
    pub fn undo(&mut self, _f: &str) -> Result<Option<String>, String> { todo!() }
    pub fn fields(&self) -> Vec<String> { todo!() }
}
pub fn lane(_e: Effect, _c: f64, _t: Thresholds) -> Lane { todo!() }
pub fn plan_fills(_m: &[FieldMatch], _t: Thresholds) -> FillPlan { todo!() }
