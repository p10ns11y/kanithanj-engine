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
