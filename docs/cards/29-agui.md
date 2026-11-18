# c29 AG-UI adapter (KSP-53) — standard

Two servers, one event shape. This card is the description both the contract README and the lab README point at.

1. Replay. `kanithanj serve --agui ADDR`: `GET /runs/<run_id>` returns that run as an AG-UI event stream over SSE (`text/event-stream`, one `data:` frame per event), then closes.
2. One operation. `kanithanj-mcp --db <db> --http 127.0.0.1:<port>`: `POST /agui` with `{"op","args","run_id"}` runs that operation and returns the same kind of SSE stream (`RUN_STARTED`, tool-call frames, `STATE_DELTA` on writes, `RUN_FINISHED` or `RUN_ERROR`). `scripts/lab-demo.sh` starts this server as well as the replay server.

Mapping: RUN_STARTED first; contract `running` -> STEP_STARTED, `done` -> STEP_FINISHED, `needs_user` -> CUSTOM `needs_user` {step, awaits, actions}, other statuses -> CUSTOM `step_<status>`; any `data` -> STATE_DELTA (JSON Patch add `/steps/<step>`); RUN_FINISHED last. Every frame built from a core event (step, CUSTOM and STATE_DELTA frames) carries that event unchanged in `rawEvent` (the AG-UI base-event field, camelCase), so clients rebuild the contract stream without loss; RUN_STARTED / RUN_FINISHED have no core event and no `rawEvent`.

Thin and read-only: a replay of the run log, no core logic, nothing submitted. Bad run ids are 400, missing runs 404, non-GET 400. Actions coming back from an AG-UI client (approve, steer, confirm) stay on the existing CLI / `serve` path for now; wiring them over HTTP is the next step. `serve --scenario` is unchanged.
