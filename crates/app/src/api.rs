//! The core's one operation table (session 5). The CLI (`kanithanj-state <db> call`), the MCP server and the ACP
//! agent all dispatch through `call`, so the same input gives the same result on every interface.
//! Every operation is labelled read, stateful or destructive. No operation submits an application, and none
//! deletes anything: rejected and superseded claims, closed postings and old Today lists are all kept.
use crate::store::Store;
use serde_json::{json, Value};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Effect {
    /// Reads only.
    Read,
    /// Writes state that can be undone or is append-only.
    Stateful,
    /// Writes state that cannot be undone through any interface (the claim chart's final states).
    Destructive,
}

impl Effect {
    pub fn as_str(self) -> &'static str {
        match self {
            Effect::Read => "read",
            Effect::Stateful => "stateful",
            Effect::Destructive => "destructive",
        }
    }
}

pub struct Op {
    pub name: &'static str,
    pub title: &'static str,
    pub description: &'static str,
    pub effect: Effect,
    pub idempotent: bool,
    /// JSON Schema for the arguments object.
    pub input: fn() -> Value,
}

fn none() -> Value {
    json!({"type": "object", "properties": {}, "additionalProperties": false})
}
fn claim_id() -> Value {
    json!({"type": "object", "required": ["id"], "additionalProperties": false,
        "properties": {"id": {"type": "string", "description": "claim id, as listed by profile"}}})
}
fn claim_fix() -> Value {
    json!({"type": "object", "required": ["id", "value"], "additionalProperties": false,
        "properties": {"id": {"type": "string"}, "value": {"type": "string", "description": "the corrected value"}}})
}
fn posting_id() -> Value {
    json!({"type": "object", "required": ["posting_id"], "additionalProperties": false,
        "properties": {"posting_id": {"type": "integer"}}})
}
fn today_args() -> Value {
    json!({"type": "object", "additionalProperties": false, "properties": {
        "date": {"type": "string", "pattern": "^\\d{4}-\\d{2}-\\d{2}$", "description": "as-of day (default: today, UTC)"},
        "filters": {"type": "object", "description": "Today filters; see the filters operation for defaults"},
        "n": {"type": "integer", "minimum": 1, "maximum": 200, "default": 20}}})
}
fn search_args() -> Value {
    json!({"type": "object", "required": ["inputs"], "additionalProperties": false, "properties": {
        "inputs": {"type": "object", "description": "{pipeline_postings?, pipeline_traces?, jobs? (local paths), packs[], checks[], past[]}"},
        "filters": {"type": "object", "description": "{q, region[], workplace[], role[], seniority[], maxAge, keepUndated, minFit, showPast}"},
        "date": {"type": "string", "pattern": "^\\d{4}-\\d{2}-\\d{2}$"},
        "limit": {"type": "integer", "minimum": 1, "default": 120}}})
}

pub const OPS: &[Op] = &[
    Op { name: "profile", title: "Profile graph", description: "Every entity and claim with its status (check, verified, rejected, superseded), tier and evidence. Read only.", effect: Effect::Read, idempotent: true, input: none },
    Op { name: "export", title: "Verified profile", description: "Only verified claims, grouped into roles, skills and projects. Read only.", effect: Effect::Read, idempotent: true, input: none },
    Op { name: "claim_verify", title: "Verify a claim", description: "STATEFUL: marks a claim verified (needs evidence). Undo with claim_reopen.", effect: Effect::Stateful, idempotent: false, input: claim_id },
    Op { name: "claim_reopen", title: "Reopen a claim", description: "STATEFUL: moves a verified claim back to check.", effect: Effect::Stateful, idempotent: false, input: claim_id },
    Op { name: "claim_reject", title: "Reject a claim", description: "DESTRUCTIVE: rejects a claim. Rejected is final and cannot be undone; the claim is kept, never deleted.", effect: Effect::Destructive, idempotent: false, input: claim_id },
    Op { name: "claim_fix", title: "Fix a claim", description: "DESTRUCTIVE: adds your corrected value as a new verified claim and supersedes the old one (final; kept, never deleted).", effect: Effect::Destructive, idempotent: false, input: claim_fix },
    Op { name: "postings", title: "Postings", description: "Stored postings with parse results, URLs and link checks. Read only.", effect: Effect::Read, idempotent: true, input: none },
    Op { name: "match", title: "Explain a match", description: "Every requirement of one posting, the verified claim that covers it, and what is missing. Read only.", effect: Effect::Read, idempotent: true, input: posting_id },
    Op { name: "today", title: "Build Today", description: "STATEFUL: filters, scores and ranks open postings, and saves the list exactly as shown (append-only). Never applies.", effect: Effect::Stateful, idempotent: false, input: today_args },
    Op { name: "today_last", title: "Last Today list", description: "The last Today list exactly as it was shown, or null. Read only.", effect: Effect::Read, idempotent: true, input: none },
    Op { name: "filters", title: "Default filters", description: "The default Today filters. Read only.", effect: Effect::Read, idempotent: true, input: none },
    Op { name: "search", title: "Search the job index", description: "Builds the live search index from local files and lists (pipeline, job index, packs, checks, past), then filters and ranks it. Read only.", effect: Effect::Read, idempotent: true, input: search_args },
];

pub fn op(name: &str) -> Option<&'static Op> {
    OPS.iter().find(|o| o.name == name)
}

fn s<'a>(a: &'a Value, k: &str) -> Result<&'a str, String> {
    a[k].as_str().ok_or_else(|| format!("{k}: string required"))
}

fn utc_day() -> String {
    chrono::Utc::now().format("%Y-%m-%d").to_string()
}

fn claim(st: &mut Store, a: &Value, ev: &str) -> Result<Value, String> {
    let id = s(a, "id")?;
    match st.claim_event(id, ev).map_err(|e| if e.contains("no rows") { format!("no claim {id}") } else { e })? {
        Some(status) => Ok(json!({"id": id, "status": status})),
        None => Err(format!("{ev} not allowed for {id}")),
    }
}

/// Run one operation. `args` is an object (null counts as {}).
pub fn call(st: &mut Store, name: &str, args: &Value) -> Result<Value, String> {
    let empty = json!({});
    let a = if args.is_null() { &empty } else { args };
    if !a.is_object() {
        return Err("arguments must be an object".into());
    }
    let o = op(name).ok_or_else(|| format!("unknown operation {name}"))?;
    if let Some(k) = a.as_object().unwrap().keys().find(|k| (o.input)()["properties"].get(k.as_str()).is_none()) {
        return Err(format!("{name}: unknown argument {k}"));
    }
    // Typed checks for the numeric and date arguments, so a wrong type is an error rather than a silent default.
    if let Some(v) = a.get("n") {
        if !v.as_u64().is_some_and(|n| (1..=200).contains(&n)) {
            return Err(format!("{name}: n must be an integer 1..200"));
        }
    }
    if let Some(v) = a.get("limit") {
        // No upper bound: the bridge asks for the whole index (limit 1000000) to keep its unfiltered copy.
        if !v.as_u64().is_some_and(|n| n >= 1) {
            return Err(format!("{name}: limit must be a positive integer"));
        }
    }
    if let Some(v) = a.get("date") {
        if !v.as_str().is_some_and(|d| chrono::NaiveDate::parse_from_str(d, "%Y-%m-%d").is_ok()) {
            return Err(format!("{name}: date must be YYYY-MM-DD"));
        }
    }
    match name {
        "profile" => st.profile_view(),
        "export" => st.export_verified(),
        "claim_verify" => claim(st, a, "VERIFY"),
        "claim_reopen" => claim(st, a, "REOPEN"),
        "claim_reject" => claim(st, a, "REJECT"),
        "claim_fix" => Ok(json!({"id": s(a, "id")?, "new_id": st.correct(s(a, "id")?, s(a, "value")?)?})),
        "postings" => Ok(Value::Array(st.postings()?)),
        "match" => st.match_one(a["posting_id"].as_i64().ok_or("posting_id: integer required")?),
        "today" => {
            let f: crate::today::Filters = match &a["filters"] {
                Value::Null => Default::default(),
                v => serde_json::from_value(v.clone()).map_err(|e| format!("filters: {e}"))?,
            };
            let n = a["n"].as_u64().unwrap_or(20) as usize;
            let day = a["date"].as_str().map_or_else(utc_day, str::to_string);
            st.build_today(&f, n, &day)
        }
        "today_last" => Ok(json!(st.last_today()?)),
        "filters" => Ok(json!(crate::today::Filters::default())),
        "search" => {
            let i: crate::search::Inputs =
                serde_json::from_value(a["inputs"].clone()).map_err(|e| format!("inputs: {e}"))?;
            let f: crate::search::Filters = match &a["filters"] {
                Value::Null => Default::default(),
                v => serde_json::from_value(v.clone()).map_err(|e| format!("filters: {e}"))?,
            };
            let day = a["date"].as_str().map_or_else(utc_day, str::to_string);
            Ok(crate::search::search(&i, &f, &day, a["limit"].as_u64().unwrap_or(120) as usize))
        }
        _ => unreachable!(),
    }
}

/// AG-UI events for one call, emitted by the core (https://docs.ag-ui.com/concepts/events). The operation is a tool
/// call inside a run; stateful and destructive operations add a STATE_DELTA naming what changed.
pub fn call_events(st: &mut Store, name: &str, args: &Value, run_id: &str) -> (Result<Value, String>, Vec<Value>) {
    let tc = format!("{run_id}:{name}");
    let mut ev = vec![
        json!({"type": "RUN_STARTED", "threadId": run_id, "runId": run_id}),
        json!({"type": "TOOL_CALL_START", "toolCallId": tc, "toolCallName": name}),
        json!({"type": "TOOL_CALL_ARGS", "toolCallId": tc, "delta": args.to_string()}),
        json!({"type": "TOOL_CALL_END", "toolCallId": tc}),
    ];
    let r = call(st, name, args);
    match &r {
        Ok(v) => {
            ev.push(json!({"type": "TOOL_CALL_RESULT", "messageId": format!("{tc}:result"), "toolCallId": tc, "role": "tool", "content": v.to_string()}));
            let effect = op(name).map_or(Effect::Read, |o| o.effect);
            if effect != Effect::Read {
                // JSON Pointer (RFC 6901) escaping for ids.
                let ptr = |id: &Value| id.as_str().unwrap_or("").replace('~', "~0").replace('/', "~1");
                let (path, value) = match name {
                    "today" => ("/today".to_string(), v.clone()),
                    "claim_fix" => {
                        (format!("/claims/{}", ptr(&v["id"])), json!({"status": "superseded", "by": v["new_id"]}))
                    }
                    _ => (format!("/claims/{}", ptr(&v["id"])), json!({"status": v["status"]})),
                };
                ev.push(json!({"type": "STATE_DELTA", "delta": [{"op": "add", "path": path, "value": value}]}));
            }
            ev.push(json!({"type": "RUN_FINISHED", "threadId": run_id, "runId": run_id, "result": v}));
        }
        Err(e) => ev.push(json!({"type": "RUN_ERROR", "message": e, "code": "operation_failed"})),
    }
    (r, ev)
}

/// The operation table as data (used by MCP tools/list, ACP available commands, and `kanithanj-state <db> ops`).
pub fn describe() -> Value {
    Value::Array(
        OPS.iter()
            .map(|o| {
                json!({"name": o.name, "title": o.title, "description": o.description, "effect": o.effect.as_str(),
                "idempotent": o.idempotent, "input": (o.input)()})
            })
            .collect(),
    )
}
