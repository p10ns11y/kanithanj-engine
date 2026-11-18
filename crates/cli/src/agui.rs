//! AG-UI adapter: contract events -> AG-UI events, served as SSE. Thin and read-only: it replays a run log;
//! actions still go through the CLI or `serve` (never submits).
use serde_json::{json, Value};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::Path;
use std::time::Duration;

/// One run's contract events as an AG-UI stream: RUN_STARTED, per event STEP_STARTED / STEP_FINISHED,
/// data as STATE_DELTA (JSON Patch under /steps/<step>), needs_user and failed as CUSTOM, then RUN_FINISHED.
/// Every frame built from a core event carries that event, unchanged, in `rawEvent` (the AG-UI base-event field),
/// so a client can rebuild the contract stream without loss. RUN_STARTED / RUN_FINISHED have no core event.
pub fn to_agui(run_id: &str, events: &[Value]) -> Vec<Value> {
    let mut out = vec![json!({"type": "RUN_STARTED", "threadId": run_id, "runId": run_id})];
    for e in events {
        let step = e["step"].as_str().unwrap_or("unknown");
        let ts = &e["ts"];
        out.push(match e["status"].as_str().unwrap_or_default() {
            "running" => json!({"type": "STEP_STARTED", "stepName": step, "timestamp": ts, "rawEvent": e}),
            "done" => json!({"type": "STEP_FINISHED", "stepName": step, "timestamp": ts, "rawEvent": e}),
            "needs_user" => json!({"type": "CUSTOM", "name": "needs_user", "value": {"step": step, "awaits": e["data"]["awaits"], "actions": e["data"]["actions"]}, "timestamp": ts, "rawEvent": e}),
            other => json!({"type": "CUSTOM", "name": format!("step_{other}"), "value": {"step": step}, "timestamp": ts, "rawEvent": e}),
        });
        if !e["data"].is_null() {
            let patch = json!([{"op": "add", "path": format!("/steps/{step}"), "value": e["data"]}]);
            out.push(json!({"type": "STATE_DELTA", "delta": patch, "rawEvent": e}));
        }
    }
    out.push(json!({"type": "RUN_FINISHED", "threadId": run_id, "runId": run_id}));
    out
}

pub fn sse(events: &[Value]) -> String {
    events.iter().map(|e| format!("data: {e}\n\n")).collect()
}

/// Response for one request. `GET /runs/<run_id>` replays the run as SSE.
/// `POST /runs/<run_id>/approve` with `{"id"}` and `POST /runs/<run_id>/steer` with `{"note","target"}`
/// append that action to the run log. A bad body is 400 JSON. A missing run is 404.
pub fn respond(home: &Path, request_line: &str, body: &str) -> (u16, String) {
    let line = request_line.lines().next().unwrap_or("");
    let mut parts = line.split_whitespace();
    match (parts.next(), parts.next()) {
        (Some("GET"), Some(path)) => replay_get(home, path),
        (Some("POST"), Some(path)) => replay_post(home, path, body),
        _ => (400, "bad request\n".into()),
    }
}

fn replay_get(home: &Path, path: &str) -> (u16, String) {
    let Some(run_id) = path.strip_prefix("/runs/") else { return (404, "not found\n".into()) };
    if run_id.contains('/') || !kanithanj_core::contract::valid_run_id(run_id) {
        return (400, "bad run id\n".into());
    }
    match kanithanj_core::log::read_run(&home.join("runs").join(format!("{run_id}.jsonl"))) {
        Ok(ev) if !ev.is_empty() => (200, sse(&to_agui(run_id, &ev))),
        _ => (404, "no such run\n".into()),
    }
}

fn human(run_id: &str, step: &str, status: &str, data: Value) -> Value {
    json!({
        "ts": "2026-11-18T00:00:00Z", "run_id": run_id, "step": step, "status": status,
        "system": "human", "si_used": false, "confidence": null, "model": null,
        "escalated_from": null, "cache": null, "data": data
    })
}

fn replay_post(home: &Path, path: &str, body: &str) -> (u16, String) {
    let mut bits = path.trim_start_matches('/').split('/');
    let (Some("runs"), Some(run_id), Some(act)) = (bits.next(), bits.next(), bits.next()) else {
        return (400, "bad request\n".into());
    };
    if bits.next().is_some() || !matches!(act, "approve" | "steer") {
        return (400, "bad request\n".into());
    }
    if !kanithanj_core::contract::valid_run_id(run_id) {
        return (400, "{\"error\":\"bad run id\"}".into());
    }
    let file = home.join("runs").join(format!("{run_id}.jsonl"));
    if kanithanj_core::log::read_run(&file).ok().filter(|e| !e.is_empty()).is_none() {
        return (404, "{\"error\":\"no such run\"}".into());
    }
    let v: Value = match serde_json::from_str(body) {
        Ok(v) => v,
        Err(e) => return (400, json!({"error": format!("invalid json: {e}")}).to_string()),
    };
    let ev = match act {
        "approve" => {
            let Some(id) = v["id"].as_str().filter(|s| !s.is_empty()) else {
                return (400, "{\"error\":\"id is required\"}".into());
            };
            human(run_id, "pick", "done", json!({"action": "approve", "id": id}))
        }
        "steer" => {
            let note = v["note"].as_str().filter(|s| !s.is_empty());
            let target = v["target"].as_str().filter(|s| !s.is_empty());
            let (Some(note), Some(target)) = (note, target) else {
                return (400, "{\"error\":\"note and target are required\"}".into());
            };
            human(run_id, "steer", "done", json!({"action": "steer", "note": note, "target": target}))
        }
        _ => return (400, "bad request\n".into()),
    };
    match kanithanj_core::log::append(&file, &ev) {
        Ok(()) => (200, json!({"ok": true, "action": act}).to_string()),
        Err(e) => (500, json!({"error": e}).to_string()),
    }
}

fn content_length(head: &str) -> usize {
    head.lines()
        .find_map(|l| {
            let (k, v) = l.split_once(':')?;
            k.eq_ignore_ascii_case("content-length").then(|| v.trim().parse().ok()).flatten()
        })
        .unwrap_or(0)
}

fn read_http(s: &mut TcpStream) -> Result<(String, String), String> {
    let _ = s.set_read_timeout(Some(Duration::from_secs(5)));
    let mut buf = Vec::new();
    let mut tmp = [0u8; 2048];
    let split = loop {
        let n = s.read(&mut tmp).map_err(|e| e.to_string())?;
        if n == 0 {
            return Err("closed".into());
        }
        buf.extend_from_slice(&tmp[..n]);
        if let Some(i) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
            break i;
        }
        if buf.len() > 65_536 {
            return Err("headers too large".into());
        }
    };
    let head = String::from_utf8_lossy(&buf[..split]).into_owned();
    let mut body = buf[split + 4..].to_vec();
    let len = content_length(&head);
    while body.len() < len {
        let n = s.read(&mut tmp).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        body.extend_from_slice(&tmp[..n]);
    }
    body.truncate(len);
    Ok((head, String::from_utf8_lossy(&body).into_owned()))
}

/// Serve until `max` requests (None = forever). Each request gets the whole replay and the connection closes.
pub fn serve_agui(home: &Path, addr: &str, max: Option<usize>, mut ready: impl FnMut(&str)) -> Result<(), String> {
    let l = TcpListener::bind(addr).map_err(|e| format!("{addr}: {e}"))?;
    ready(&l.local_addr().map_err(|e| e.to_string())?.to_string());
    for (n, s) in l.incoming().enumerate() {
        let mut s = s.map_err(|e| e.to_string())?;
        let (head, req_body) = read_http(&mut s)?;
        let (code, body) = respond(home, &head, &req_body);
        let ct = if code == 200 && body.starts_with("data:") {
            "text/event-stream"
        } else if code == 200 || body.starts_with('{') {
            "application/json"
        } else {
            "text/plain"
        };
        let head = format!("HTTP/1.1 {code} {}\r\nContent-Type: {ct}\r\nCache-Control: no-cache\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", if code == 200 { "OK" } else { "ERR" }, body.len());
        s.write_all(head.as_bytes()).and_then(|_| s.write_all(body.as_bytes())).map_err(|e| e.to_string())?;
        if max.is_some_and(|m| n + 1 >= m) {
            break;
        }
    }
    Ok(())
}
