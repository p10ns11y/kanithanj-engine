# loop/

Per-chunk run log and scoreboard for the working loop (tstack /replan, /tomato -> pstack sizing + skills -> verify -> push checks -> push to main -> tstack /harvest -> Linear).

- `runs.jsonl`: one row per chunk: chunk id, Linear issue, effort size, models, start/end, commits, SHA, tests added, check results, mutation score, eval deltas, rework loops. Unknown = `null`, never guessed. Rows c01-c07 are backfilled from git history, `gh run list` and `docs/verify/`; effort, models and rework were not recorded then, so they are null.
- `scoreboard.py`: renders `SCOREBOARD.md` and `scoreboard.svg`. `--check` fails if they are stale (CI job `loop`, gate 6b).
- After each push: append the chunk row, run `python3 loop/scoreboard.py`, commit with the next chunk, then `/harvest <SHA>`.

## Durable runs (tstack-state)

Needs `tstack-state` on PATH (`plugins/tstack/scripts/install.sh`). State lives at `~/.local/share/tstack/state.sqlite`, outside git.

- Start of a session: `tstack-state resume --map kanithanj` lists steps started but not ended and stale open blocks.
- Each loop step: `id=$(scripts/loop-effect.sh step-start <chunk> <step>)` ... `scripts/loop-effect.sh step-end $id ok`. Restarting a crashed step returns the same id.
- Run log: `scripts/loop-effect.sh append-run row.json` appends once per chunk+SHA (key `<chunk>:<sha>:log-row`).
- Linear comment: skip if `scripts/loop-effect.sh check <chunk>:<sha>:linear-comment`; after posting, `record <key> linear-comment <url>`.
- `scripts/gate.sh` stops when a `FREEZE` file exists (exit 3) and records each passed check per clean commit SHA, so a rerun on the same SHA skips passed ones. A new SHA, a dirty tree or `GATE_FORCE=1` reruns everything.
