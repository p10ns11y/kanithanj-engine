# c29 AG-UI adapter (KSP-53) — standard

Spec, written before the build. `kanithanj serve --agui ADDR`: `GET /runs/<run_id>` returns that run as an AG-UI event stream over SSE (`text/event-stream`, one `data:` frame per event), then closes.

Mapping: RUN_STARTED first; contract `running` -> STEP_STARTED, `done` -> STEP_FINISHED, `needs_user` -> CUSTOM `needs_user` {step, awaits, actions}, other statuses -> CUSTOM `step_<status>`; any `data` -> STATE_DELTA (JSON Patch add `/steps/<step>`); RUN_FINISHED last.

Thin and read-only: a replay of the run log, no core logic, nothing submitted. Bad run ids are 400, missing runs 404, non-GET 400. Actions coming back from an AG-UI client (approve, steer, confirm) stay on the existing CLI / `serve` path for now; wiring them over HTTP is the next step. `serve --scenario` is unchanged.
