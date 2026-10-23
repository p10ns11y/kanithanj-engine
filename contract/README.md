# contract

Placeholder. The event contract (schemas, fixtures, contract tests) lands here in Phase 1.

## CLI contract (kanithanj.cli/v1)

`kanithanj-state <db> <today|today-last|match|filters>` print exactly one JSON envelope:
`{"schema":"kanithanj.cli/v1","command":…,"ok":true,"data":…}` or `{"…","ok":false,"error":…}` (exit 1).
Schema: `schemas/cli.schema.json`. Goldens on synthetic fixtures: `fixtures/cli/` (regenerate with
`UPDATE_GOLDEN=1 cargo test -p kanithanj-app --test cli_contract`); broken envelopes: `fixtures/cli-invalid.jsonl`.
Additive fields keep v1; renames or removals bump the version. UIs are thin clients of these commands.

## Interfaces (session 5)

The core has one operation table (`crates/app/src/api.rs`): `profile`, `export`, `claim_verify`, `claim_reopen`,
`claim_reject`, `claim_fix`, `postings`, `match`, `today`, `today_last`, `filters`, `search`. Every interface
dispatches through it, so the same input gives the same result everywhere:

| Interface | Run | Notes |
|---|---|---|
| CLI | `kanithanj-state <db> call <op> '<json args>'` | `kanithanj.cli/v1` envelope; `ops` lists the table |
| MCP stdio | `kanithanj-mcp --db <db>` | JSON-RPC 2.0, protocol 2025-06-18, tools = operations |
| MCP HTTP | `kanithanj-mcp --db <db> --http 127.0.0.1:4192` | `POST /mcp`; binds 127.0.0.1 only; non-local `Origin` gets 403 |
| ACP | `kanithanj-acp --db <db>` | prompts are `/<op> {json}`; each runs as a tool call (`read` or `edit`) |
| AG-UI | `kanithanj-state <db> agui <op> '<json>'`, or `POST /agui` on the MCP HTTP server (SSE) | RUN_STARTED, TOOL_CALL_*, STATE_DELTA for writes, RUN_FINISHED / RUN_ERROR |

Effects: read (`readOnlyHint`), **STATEFUL** (`claim_verify`, `claim_reopen`, `today`), **DESTRUCTIVE**
(`claim_reject`, `claim_fix`: final chart states, kept but not undoable). The label is in the MCP annotations, the
description and `_meta["kanithanj/effect"]`. No operation submits an application, and no operation deletes anything.

One contract suite (`crates/app/tests/interfaces.rs`) runs `fixtures/interfaces/scenarios.json` through the CLI,
MCP stdio, MCP HTTP and ACP on fresh synthetic stores and requires identical results, equal to
`fixtures/interfaces/results.json`.

Registering the MCP server with an MCP client (stdio; the client starts the process):

```json
{ "mcpServers": { "kanithanj": { "command": "/path/to/target/release/kanithanj-mcp", "args": ["--db", "/path/to/state.db"] } } }
```

Or start `kanithanj-mcp --db <db> --http 127.0.0.1:4192` and register `{ "url": "http://127.0.0.1:4192/mcp" }`.
