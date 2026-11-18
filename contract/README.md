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
| AG-UI | `kanithanj-state <db> agui <op> '<json>'`, or `POST /agui` on the MCP HTTP server (SSE). Replay is a different process: `kanithanj serve --agui` then `GET /runs/<run_id>`. Both are in [docs/cards/29-agui.md](../docs/cards/29-agui.md). | RUN_STARTED, TOOL_CALL_*, STATE_DELTA for writes, RUN_FINISHED / RUN_ERROR |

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

## CCM command layer (session 6)

Command, Count, Motion (`crates/app/src/ccm.rs`). Thin clients send key tokens (`keys`: `5j`, `gq`, `y`,
`<Enter>`, `<Esc>`, `<C-r>`) or command strings (`command`: `:verify <id>`, `:today 2026-10-23`); the core parses
them with one grammar and each complete command is exactly one operation call (`parse` shows the mapping without
running it). The view (screen, cursor, mode, pending keys, search) is persisted in `view_state`, so every
interface and every restart sees the same screen; `view` returns it ready to draw.

Undo / redo: every change to claims and Today goes to `action_log` with its inverse, whichever interface made it.
`undo` runs the inverse through the same operations (chart guards still apply); `redo` re-applies; a new change
clears redo. Rejected and superseded claims are final, so undo refuses at them with the reason. Moves are not
undo steps (as in Vim). Counts work only on moves; `y`/`n` mean verify/reject; `o` on a posting returns its URL
for the client to open. Nothing submits an application. ACP prompts that don't start with `/` run as `command`.

## Voiced Vim (session 7)

Speech becomes the same command strings the CCM grammar runs; nothing new is reachable by voice.

- **Local speech-to-text only.** `voice_audio {path}` transcribes a local 16 kHz mono WAV on this device with
  whisper.cpp (`KANITHANJ_WHISPER_BIN`, `KANITHANJ_WHISPER_MODEL`, English first, biased to the command
  vocabulary). No network, no cloud; the lab glue writes the clip to a private temp dir and deletes it at once.
  `voice {text}` takes a transcript from any other local engine.
- **Mic:** `mic {state: muted|ptt|listening}`, or `:listen`, `:ptt`, `:mute`. Muted means closed: `voice`,
  `voice_audio` and `voice_start` refuse, nothing is transcribed or logged, and the glue holds no audio stream.
  Starts muted, and is forced muted again after an unclean shutdown. Voice can only mute ("stop listening");
  unmuting is key only.
- **Addressing:** an utterance acts only when the window is focused (`focused: true`) or it starts with the wake
  word "kanithanj". Others are logged as not addressed and do nothing.
- **Grammar:** clauses split on commas, "then", "and"; "no wait", "actually", "wait", "scratch that" drop the clause
  before; a pause heard as a comma inside "down, three" or "search, rust" is joined. next/previous/down N/up N,
  top, bottom, open, open third, back, why, today, queue / check list, profile, search …, help, undo, redo, again,
  refresh, cancel, verify / true, reject / not true / skip, reopen, yes, no, stop listening. Fix by voice and
  submitting are refused with the reason.
- **References** ("that", "it") are fixed by `voice_start` to the focus when speech began, or to the focus after a
  move spoken earlier in the same utterance. Keys pressed while speaking apply at once; the utterance is then
  checked against the state after them: a target whose status changed is rejected with the reason, and a verb
  already done by a key press during the speech counts once.
- **Readback (tier 2):** `n` / `:reject` and `:fix` by keys, and verify / reject / reopen by voice, set
  `view.readback` instead of running. `y` / `<Enter>` / "yes" confirm; `n` / `<Esc>` / "no" cancel; any other key
  cancels and is then run. A pending readback survives a restart and is never applied by it. Direct op calls
  (`claim_reject` over MCP/CLI) stay immediate.
- **Log:** `voice_log` lists each utterance with addressed, start focus, and per clause the command, op calls and
  results (or the rejection reason). The screen message is the action strip: ✓ done, ? asked, ✗ rejected.
- **Fixtures:** `fixtures/voice/manifest.json` + `gen.sh` make the audio with text-to-speech (piper, espeak-ng);
  no real voice is recorded and no audio is committed. `tests/voice.rs` runs them through whisper.cpp when
  `KANITHANJ_VOICE_FIXTURES` and the whisper env vars are set.
