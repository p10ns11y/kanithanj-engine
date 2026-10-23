//! MCP server over the core operation table (session 5): JSON-RPC 2.0, newline-delimited on stdio, or
//! Streamable HTTP (POST /mcp, JSON responses) bound to 127.0.0.1 only. The HTTP side also serves the core's
//! AG-UI events as SSE (POST /agui). Tools carry MCP annotations; stateful and destructive tools say so in
//! their annotations, their description and `_meta.kanithanj/effect`. No tool submits an application.
use crate::api::{self, Effect};
use crate::store::Store;
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};

pub const PROTOCOL: &str = "2025-06-18";

pub fn tools() -> Value {
    Value::Array(
        api::OPS
            .iter()
            .map(|o| {
                json!({"name": o.name, "title": o.title, "description": o.description, "inputSchema": (o.input)(),
                "annotations": {"title": o.title, "readOnlyHint": o.effect == Effect::Read,
                    "destructiveHint": o.effect == Effect::Destructive, "idempotentHint": o.idempotent, "openWorldHint": false},
                "_meta": {"kanithanj/effect": o.effect.as_str()}})
            })
            .collect(),
    )
}

fn ok(id: &Value, result: Value) -> Value {
    json!({"jsonrpc": "2.0", "id": id, "result": result})
}
fn err(id: &Value, code: i64, message: &str) -> Value {
    json!({"jsonrpc": "2.0", "id": id, "error": {"code": code, "message": message}})
}

/// One JSON-RPC message in, at most one out (notifications get none).
pub fn handle(st: &mut Store, msg: &Value) -> Option<Value> {
    let id = msg.get("id")?.clone();
    let p = &msg["params"];
    Some(match msg["method"].as_str().unwrap_or("") {
        "initialize" => ok(
            &id,
            json!({"protocolVersion": PROTOCOL, "capabilities": {"tools": {"listChanged": false}},
            "serverInfo": {"name": "kanithanj", "title": "kanithanj core", "version": env!("CARGO_PKG_VERSION")},
            "instructions": "Local kanithanj core. Read tools are safe; STATEFUL and DESTRUCTIVE tools change the local profile store. No tool submits an application."}),
        ),
        "ping" => ok(&id, json!({})),
        "tools/list" => ok(&id, json!({"tools": tools()})),
        "tools/call" => {
            let name = p["name"].as_str().unwrap_or("");
            if api::op(name).is_none() {
                return Some(err(&id, -32602, &format!("unknown tool {name}")));
            }
            match api::call(st, name, &p["arguments"]) {
                Ok(v) => ok(
                    &id,
                    json!({"content": [{"type": "text", "text": v.to_string()}], "structuredContent": {"result": v}, "isError": false}),
                ),
                Err(e) => ok(&id, json!({"content": [{"type": "text", "text": e}], "isError": true})),
            }
        }
        m => err(&id, -32601, &format!("method not found: {m}")),
    })
}

pub fn serve_stdio(st: &mut Store, input: impl BufRead, mut out: impl Write) -> std::io::Result<()> {
    for line in input.lines() {
        let line = line?;
        if line.trim().is_empty() {
            continue;
        }
        let reply = match serde_json::from_str::<Value>(&line) {
            Ok(m) => handle(st, &m),
            Err(e) => Some(err(&Value::Null, -32700, &e.to_string())),
        };
        if let Some(r) = reply {
            writeln!(out, "{r}")?;
            out.flush()?;
        }
    }
    Ok(())
}

fn respond(s: &mut TcpStream, code: &str, ctype: &str, body: &str) -> std::io::Result<()> {
    write!(s, "HTTP/1.1 {code}\r\ncontent-type: {ctype}\r\ncontent-length: {}\r\ncache-control: no-store\r\nconnection: close\r\n\r\n{body}", body.len())
}

fn local_origin(o: &str) -> bool {
    ["http://127.0.0.1", "http://localhost", "http://[::1]"].iter().any(|p| o == *p || o.starts_with(&format!("{p}:")))
}

/// Host must name the loopback address we bound, so a rebinding DNS name (evil.test -> 127.0.0.1) is refused
/// even when the client sends no Origin.
fn local_host(h: &str, port: u16) -> bool {
    ["127.0.0.1", "localhost", "[::1]"].iter().any(|n| h.eq_ignore_ascii_case(&format!("{n}:{port}")))
}

fn one(st: &mut Store, s: TcpStream) -> std::io::Result<()> {
    s.set_read_timeout(Some(std::time::Duration::from_secs(10)))?;
    let port = s.local_addr()?.port();
    let mut r = BufReader::new(s.try_clone()?);
    let mut first = String::new();
    r.read_line(&mut first)?;
    let (mut len, mut origin, mut host, mut ctype) = (0usize, None, None, String::new());
    loop {
        let mut h = String::new();
        if r.read_line(&mut h)? == 0 || h.trim().is_empty() {
            break;
        }
        let (k, v) = h.split_once(':').unwrap_or((&h, ""));
        match k.trim().to_ascii_lowercase().as_str() {
            "content-length" => len = v.trim().parse().unwrap_or(0),
            "origin" => origin = Some(v.trim().to_string()),
            "host" => host = Some(v.trim().to_string()),
            "content-type" => ctype = v.trim().to_ascii_lowercase(),
            _ => {}
        }
    }
    let mut s = s;
    if len > 1 << 20 {
        return respond(&mut s, "413 Payload Too Large", "text/plain", "body too large");
    }
    let mut body = vec![0; len];
    r.read_exact(&mut body)?;
    if !host.as_deref().is_some_and(|h| local_host(h, port)) {
        return respond(&mut s, "421 Misdirected Request", "text/plain", "host not allowed");
    }
    // DNS-rebinding guard: browsers send Origin; only local pages may call.
    if origin.as_deref().is_some_and(|o| !local_origin(o)) {
        return respond(&mut s, "403 Forbidden", "text/plain", "origin not allowed");
    }
    let mut parts = first.split_whitespace();
    let (method, path) = (parts.next().unwrap_or(""), parts.next().unwrap_or(""));
    // JSON only: a cross-site form or text/plain POST can't be sent without a CORS preflight we never answer.
    if method == "POST" && !ctype.starts_with("application/json") {
        return respond(&mut s, "415 Unsupported Media Type", "text/plain", "content-type must be application/json");
    }
    let msg: Result<Value, _> = serde_json::from_slice(&body);
    match (method, path) {
        ("GET", "/health") => respond(&mut s, "200 OK", "application/json", r#"{"ok":true}"#),
        ("POST", "/mcp") => match msg {
            Ok(m) => match handle(st, &m) {
                Some(v) => respond(&mut s, "200 OK", "application/json", &v.to_string()),
                None => respond(&mut s, "202 Accepted", "application/json", ""),
            },
            Err(e) => respond(
                &mut s,
                "400 Bad Request",
                "application/json",
                &err(&Value::Null, -32700, &e.to_string()).to_string(),
            ),
        },
        ("POST", "/agui") => {
            let m = msg.unwrap_or(Value::Null);
            let run = m["run_id"].as_str().unwrap_or("run").to_string();
            let (_, ev) = api::call_events(st, m["op"].as_str().unwrap_or(""), &m["args"], &run);
            let sse: String = ev.iter().map(|e| format!("data: {e}\n\n")).collect();
            respond(&mut s, "200 OK", "text/event-stream", &sse)
        }
        _ => respond(&mut s, "404 Not Found", "text/plain", "not found"),
    }
}

/// Serve on `addr` (must be 127.0.0.1:<port>; port 0 picks one). `bound` gets the real address once listening.
pub fn serve_http(st: &mut Store, addr: &str, bound: impl FnOnce(String)) -> std::io::Result<()> {
    if !addr.starts_with("127.0.0.1:") {
        return Err(std::io::Error::other("the MCP HTTP server binds 127.0.0.1 only"));
    }
    let l = TcpListener::bind(addr)?;
    bound(l.local_addr()?.to_string());
    for s in l.incoming() {
        if let Err(e) = s.and_then(|s| one(st, s)) {
            eprintln!("kanithanj-mcp: {e}");
        }
    }
    Ok(())
}
