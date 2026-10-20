# c29-acp ACP adapter (KSP-54) — standard

Spec, written before the build. `kanithanj acp [--allow approve,prepare]`: Agent Client Protocol over stdio (JSON-RPC lines, protocol version 1).

- initialize, session/new (ids sess-N), session/prompt, session/cancel. A prompt is one command line: `why <run> <id>`, `status <run>`, `followups`, `apply_url <run>`, `approve <run> <id>`, `prepare <run>`.
- Output streams as `session/update` `agent_message_chunk` (the same text as the CLI), then the reply `{stopReason: end_turn | refusal}`.
- Deny by default, like MCP: approve and prepare are refused unless `--allow`ed. Even then, the agent sends `session/request_permission` to the client first (the needs_user step); anything but "allow", including no answer, is a refusal.
- Thin, and nothing submits.
