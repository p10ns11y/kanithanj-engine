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

`src/screen.ts` turns (events, actions) into one screen: the single next tap, station lanes (`rule` / `quick` / `SI` / `you`), and pick cards with preference, general and combined scores, each with % known, thin / veto / pending marks and a Why? per layer, all read from the ranked rows. `proto/` is the prototype page (placeholder scores in `proto/placeholder.ts`, synthetic):

```
npx vite build proto --outDir dist && python3 -m http.server -d proto/dist 8831
```
- `src-tauri/` (KSP-62): Tauri 2 desktop shell around the web build. Linux build deps: `pkg-config libwebkit2gtk-4.1-dev libsoup-3.0-dev libjavascriptcoregtk-4.1-dev libglib2.0-dev libgtk-3-dev librsvg2-dev`. Build: `npx tauri build --no-bundle --ci` (runs `build:web` first). CI job `tauri-desktop` does the same: no bundling, no signing, no auto-update.

## Live mode (KSP-55 live)

`live/` is the live page: search with filters, the pack queue, the apply view with answers to copy, and "I submitted it".
It runs only on 127.0.0.1 and reads all personal data at runtime from local paths; none of it is in git.
The fixture prototype (`proto/`, `npm run build:web`) is unchanged and keeps its Prototype badge; the live page has none.

```
scripts/lab-live.sh PACKS_DIR [DATA_DIR]      # build, one-time history import, then http://127.0.0.1:4180/
scripts/lab-live-bundle.sh OUT_DIR            # on the box: copy packs + job index + posting-check + history into one folder
```

- Pure parts are in `src/live/` (tested on synthetic data): `packs.ts` (newest pack per posting, fields, note, CV),
  `search.ts` (one index from the pipeline's ingest + select and `KANITHANJ_JOBS`, deduped by URL; rule filters for region,
  workplace, role, level, freshness and fit; rule ranking), `draft.ts` (a v0 pack from CLAIMS.md rows with a link or a number,
  verbatim; the note stays for him), `run.ts` (the `serve --loop` lines for one chosen posting, stations from the run).
- `live/server.ts` is the local bridge: it drives `kanithanj serve --loop` (today, approve, prepare, apply, submitted, followups)
  and proxies `serve --agui` (`GET /runs/<run_id>`). `apply` only returns the posting URL; `submitted` is sent only on his tap.
- `scripts/appdb.py` is the local app DB (SQLite): a one-time, read-only (`mode=ro`) import of the old collab-finder DB,
  the week37 ledger and WATCHLIST.json, idempotent, with counts. Search hides roles he applied to or was rejected from.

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
- ui-sdk and agent-browser are not used yet.
- Check: `npm run build:web && npm run check:dist` (the surface is one lazy chunk, absent from the entry chunk).
- Live pages (real data): off by default. `?agent=on` opts in, stored locally, and a badge shows; `?agent=off` or the
  badge button turns it off. Read and navigate only.
- Live tools: `today_view`, `today_nav` (allowlisted view keys only), `jobs_search`. The search page gets `jobs_search` only.
- Never exposed: claims, undo/redo, `:` commands, voice, open URL, draft/prepare/apply/submitted/check/refresh.
- The confirm page gets nothing.
- Check: `npm run build:live && npm run check:dist:live`.
- `today_nav` also refuses while Today asks a yes/no question (reject, fix): that answer is his.

### Today safety (live)
- A y or Enter pressed before a reject/fix question showed, or within 600 ms of it, is held, never sent
  (`src/today/gate.ts`). Typing a word with a missed `/` can no longer reject a claim.
- `#keys=` replay links take view keys only, so a link cannot verify, reject, fix or undo.
- Prepare fails out loud: with no run back, the list stays and says why (`src/live/prepare.ts`).
