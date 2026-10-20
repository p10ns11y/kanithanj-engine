# c28 MCP adapter (KSP-52, scoped per KSP-40) — high

Spec, written before the build. `kanithanj mcp [--allow a,b]`: MCP over stdio, newline-delimited JSON-RPC 2.0, protocol 2025-06-18.

- Thin: each tool builds the CLI argv and calls the same `run()`; the tool text is byte-equal to the CLI output.
- Deny by default: `why`, `status`, `followups`, `apply_url` (read-only) are listed; `approve`, `prepare`, `mark_submitted` exist only with `--allow`. Unknown tools and unknown `--allow` names are errors. No tool submits anything.
- `mark_submitted` records that HE submitted and needs an idempotency `key`; a repeated key is a no-op (`mcp-effects.jsonl` in the home).
- Resources: `kanithanj://runs/{run}/events` (contract event lines) and `kanithanj://runs/{run}/candidates` (gate-passing postings). Run ids are validated; anything else is an error.
- Methods: initialize, ping, tools/list, tools/call, resources/list, resources/read; notifications get no reply; bad JSON gets -32700.

Done when: tests cover the above and a live stdio session on the 20 Oct pull returns `why` byte-equal to the CLI.
