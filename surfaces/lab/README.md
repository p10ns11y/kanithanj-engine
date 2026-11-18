# surfaces/lab

Event-replay lab (Fernway port). Owned by Kanithanj Desk (design, KSP-55).

- Reads only the core JSON event stream. Golden fixture: `../../core/tests/fixtures/events.jsonl` (single copy, owned by core).
- Sends only six user actions: `choose`, `approve_answer`, `show_field`, `undo_fill`, `confirm_submitted`, `not_yet` (`src/actions.ts`).
- `src/flow.ts` is a UI-only XState v5 machine; `src/view.ts` is a pure selector. No ranking, scoring, thresholds or wording decisions live here.
- `src/agui.ts` (KSP-53): reads `kanithanj serve --agui` (SSE, `GET /runs/<run_id>`) or replays the fixture as the same AG-UI stream with no core running, and hands each step frame's `rawEvent` to `contract.ts`. Step frames without `rawEvent` are counted as `lossy`, never rebuilt. The core adapter sends `rawEvent` on every frame built from a core event, so a live stream reads with 0 lossy.
- `rankedRows` / `layerText` in `src/view.ts` show preference, general and combined scores with coverage exactly as received; `rowMarks` reads the core's `thin` (bool) and `work_rights` (`pass` | `fail` | `pending`) row marks.
- System 1 / System 2 rules are asserted on the stream in `test/s1-rules.test.ts`; the lab only displays them.

```
npm ci && npm test && npm run typecheck
```

## KSP-55 round, milestone 1

`src/screen.ts` turns (events, actions) into one screen: the single next tap, station lanes in plain words (Rules, Quick hint, SI thinking, You), and pick cards with preference, general and combined scores as "80 out of 100, 100% of the inputs known", thin / veto / pending marks and a Why? per layer, all read from the ranked rows. The blank first screen says what the timeline is. Choose this job is on the card. Pause, stop and undo sit on the screen. `proto/` is the prototype page (placeholder scores in `proto/placeholder.ts`, synthetic):

```
npx vite build proto --outDir dist && python3 -m http.server -d proto/dist 8831
```
- `src-tauri/` (KSP-62): Tauri 2 desktop shell around the web build. Linux build deps: `pkg-config libwebkit2gtk-4.1-dev libsoup-3.0-dev libjavascriptcoregtk-4.1-dev libglib2.0-dev libgtk-3-dev librsvg2-dev`. Build: `npx tauri build --no-bundle --ci` (runs `build:web` first). CI job `tauri-desktop` does the same: no bundling, no signing, no auto-update.

## Live mode (KSP-55 live)

`live/` is the live app: one page with four places and shared navigation. Design note, rubric and evidence: `docs/redesign.md`.

```mermaid
flowchart LR
  P((person)) -->|tap or key| A["live/app.ts<br/>one page, #/routes"]
  A -->|"keys / command"| B["live/server.ts<br/>bridge, 127.0.0.1 only"]
  B -->|"kanithanj-state call"| C["core: view, notice, question,<br/>one score with reasons"]
  B -->|"serve --loop"| R["core: runs<br/>prepare, apply, submitted"]
  A -. "opt-in, read and move only" .-> W["WebMCP tools"]
  P -->|Submit, on their site| J[(job page)]
```

```
scripts/lab-demo.sh                           # made-up sample data, no arguments, opens the app
scripts/lab-live.sh PACKS_DIR [DATA_DIR]      # your data: build, one-time history import, then http://127.0.0.1:4180/
scripts/lab-live-bundle.sh OUT_DIR            # on the box: copy packs + job index + posting-check + history into one folder
```

- Places: Today (`#/today`), Find (`#/find`), Applications (`#/applications`, `#/apply?job=…`), Your facts (`#/facts`, `#/facts/all`),
  and a first-run welcome (`#/start`). A reload or the back button lands where the person was. `/today.html` and `/confirm.html` redirect.
- Thin client: Today and the fact lists are the core's screens. A tap sends the same key tokens a key press would
  (`src/today/today.ts`: `onRow`, `tap`, `filterKeys`, `fixCommand`); the page draws `view.notice` and asks `view.readback.question`.
- Every action has a button. Keys are accelerators (More, Keyboard shortcuts). Tab, and Enter or Space on a control, stay the browser's.
- One score: the core's Today score out of 100, with its reasons. Find shows no number. Facts show no number.
- Words live in `src/app/words.ts` (tested); routes in `src/app/route.ts`; HTML in `live/views.ts`; styles and tokens in `live/app.css`.
- `live/server.ts` is the local bridge: it drives `kanithanj serve --loop` and `kanithanj-state call`, and proxies `serve --agui`.
  It answers only its own pages (`src/live/guard.ts`: Host and Origin), sends a CSP that forbids outside requests,
  and never submits: `apply` only returns the posting URL; `submitted` is sent only on his tap.
- First run: with no folders given the bridge keeps applications and added jobs in its own home; `#/start` takes a jobs
  file and a facts file picked in the page (`POST /api/add`), and every fact enters as "check".
- `scripts/appdb.py` is the local app DB (SQLite): a one-time, read-only import of history. Find hides roles he applied to or was rejected from.

## Agent surface (optional, WebMCP)

An SI agent in the browser can read the prototype's screen and point at things. It can never press his buttons.

```mermaid
flowchart LR
  F[events.jsonl] --> S["screen() / render()<br/>unchanged"] --> P[proto/main.ts paint]
  P -->|"Port: getScreen, point, seek(rewind)<br/>no tap"| A["src/agent-surface.ts<br/>pure tools"]
  P -. "feature detected and not ?enhance=off and not Tauri" .-> D["dynamic import<br/>proto/enhance/webmcp.ts"]
  D -->|registerTool| W["document.modelContext"]
  A --> D
  H((person)) -->|tap| P
```

- Four tools, all flagged as untrusted content: `lab_snapshot` and `lab_why` are read-only, `lab_point` highlights
  the next action or a card, `lab_seek` only rewinds the replay.
- No tool can tap, so every wait stays the person's.
- Loaded only when the browser has WebMCP; off in Tauri and with `?enhance=off`. Without it the page is unchanged.
- ui-sdk (the MCP-UI SDK, for hosts that draw UI inside an SI chat) and agent-browser are not used: the lab is its own page.
- Check: `npm run build:web && npm run check:dist` (the surface is one lazy chunk, absent from the entry chunk).
- Live app (real data): off by default. `?agent=on` or the More menu opts in, stored locally; `?agent=off`, the More menu or
  the badge button turns it off. The badge shows only while tools are registered with the browser.
- Live tools: `today_view`, `today_nav` (allowlisted view keys only), `jobs_search`.
- Never exposed: the fact lists (not readable, not enterable: `gq`, `gp`, `h` are off the allowlist), undo/redo, `:` commands,
  voice, open URL, add/draft/prepare/apply/submitted/check/refresh.
- `today_nav` refuses while Today asks a yes/no question (reject, fix): that answer is his.
- Check: `npm run build:live && npm run check:dist:live`.

### Safety (live)
- A y or Enter pressed before a reject/fix question showed, or within 600 ms of it, is held, never sent
  (`src/today/gate.ts`); the dialog's yes button sleeps for the same 600 ms, and a second tap on an answer does nothing.
- Reject and fix always ask first, in the core's words, naming the fact by its value. The old `/api/claim`, which rejected without asking, is gone.
- Prepare fails out loud, in plain words (`src/live/prepare.ts`). Links out are web addresses only (`webUrl`).

### Working on its own, what changed, and bots

```mermaid
stateDiagram-v2
  [*] --> off
  off --> session: start (this session)
  session --> off: stop, or the app starts again
  off --> trusted: enable
  session --> trusted: enable
  trusted --> off: disable, or a new version
```

- Off by default: the app only does what you tap. With consent it builds today's list at start, takes in a fetched
  pull, and asks job sites which postings are still open. Answers, facts and Submit always stay yours.
- Consent lives in the core (`consent`, `consent_set`); `enable` lasts until the version changes (crate version, plus
  `KANITHANJ_BUILD_ID` when set: bump one per release). Consent changes never enter the undo log.
- What changed (`#/activity`): your changes with undo state, the app's own acts (`activity.jsonl` in its home), consent
  changes, and each application step by step. Core op `activity` returns the core's three records.
- Bots: `kanithanj-mcp` offers slash commands (MCP prompts) `start`, `stop`, `enable`, `disable`, `today`, `facts`,
  `activity`. They only instruct the host; `enable` asks first; `facts` confirms only after you answer.
