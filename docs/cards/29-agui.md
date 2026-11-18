# c29 AG-UI adapter (KSP-53) — standard

Spec, written before the build. `kanithanj serve --agui ADDR`: `GET /runs/<run_id>` returns that run as an AG-UI event stream over SSE (`text/event-stream`, one `data:` frame per event), then closes.

Mapping: RUN_STARTED first; contract `running` -> STEP_STARTED, `done` -> STEP_FINISHED, `needs_user` -> CUSTOM `needs_user` {step, awaits, actions}, other statuses -> CUSTOM `step_<status>`; any `data` -> STATE_DELTA (JSON Patch add `/steps/<step>`); RUN_FINISHED last. Every frame built from a core event (step, CUSTOM and STATE_DELTA frames) carries that event unchanged in `rawEvent` (the AG-UI base-event field, camelCase), so clients rebuild the contract stream without loss; RUN_STARTED / RUN_FINISHED have no core event and no `rawEvent`.

Thin: a replay of the run log, nothing submitted. Bad run ids are 400, missing runs 404. `POST /runs/<run_id>/approve` with `{"id"}` and `POST /runs/<run_id>/steer` with `{"note","target"}` append that action to the run log (400 JSON on a bad body, 404 when the run is missing). `serve --scenario` is unchanged.
