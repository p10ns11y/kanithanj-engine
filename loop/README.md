# loop/

Per-chunk run log and scoreboard for the working loop (tstack /replan, /tomato -> pstack sizing + skills -> verify -> push checks -> push to main -> tstack /harvest -> Linear).

- `runs.jsonl`: one row per chunk: chunk id, Linear issue, effort size, models, start/end, commits, SHA, tests added, check results, mutation score, eval deltas, rework loops. Unknown = `null`, never guessed. Rows c01-c07 are backfilled from git history, `gh run list` and `docs/verify/`; effort, models and rework were not recorded then, so they are null.
- `scoreboard.py`: renders `SCOREBOARD.md` and `scoreboard.svg`. `--check` fails if they are stale (CI job `loop`, gate 6b).
- After each push: append the chunk row, run `python3 loop/scoreboard.py`, commit with the next chunk, then `/harvest <SHA>`.
