# Live lab redesign: design note and proof

One app instead of three pages. Every action has a button. One score. Plain words. The core still owns state,
search and ranking; the page is a thin client.

## Shape

```mermaid
flowchart LR
  subgraph app["one page, shared navigation"]
    T["Today<br/>#/today"] --> A["Apply, 3 steps<br/>#/apply?job="]
    F["Find<br/>#/find"] --> A
    P["Applications<br/>#/applications"] --> A
    Q["Your facts<br/>#/facts, #/facts/all"]
    S["Welcome (first run)<br/>#/start"] --> T
  end
  A -->|"Open the job page (his tap)"| J[(their site: he presses Submit)]
  A -->|"Yes, I submitted it (his tap)"| L[follow-up date]
```

```mermaid
sequenceDiagram
  participant H as person
  participant P as page (thin)
  participant C as core
  H->>P: tap "Not true" on fact 3
  P->>C: keys "3Gn" (same tokens a key press sends)
  C-->>P: view.readback.question: Mark “Rust” as not true? This is final.
  P->>H: dialog; "Yes" sleeps 600 ms; focus on "No, keep it"
  H->>P: tap Yes
  P->>C: keys "y" (only while the core still asks)
  C-->>P: view.notice {text, undo: false}
```

## The eight findings

| # | Found | Now |
|---|---|---|
| 1 | Three pages, URLs to remember, header out of step | One page, 4 tabs, the address names the place; the core's screen and the address follow each other |
| 2 | Today keyboard-only, 15-key help bar | Buttons for everything; keys under More, Keyboard shortcuts; Tab is the browser's again |
| 3 | Two scores, "match 0%" on every card | One score out of 100 with its reasons (they sum to it, tested in the core); Find shows no number |
| 4 | Good news in red, one word per line, "u undoes" after a final reject | Tones with words; no claim about a post with no readable requirements; core says "final" |
| 5 | Empty states with no next step | Every empty list says why and has one button (5 of 5) |
| 6 | "CV none named…", placeholder notes, dead step rail | Sentences that say what to do; placeholders never shown; 3 steps driven by the run |
| 7 | Setup is a shell script | `scripts/lab-demo.sh` (no arguments); `#/start` takes a jobs file and a facts file in the page |
| 8 | Agent badge shown without WebMCP | Badge only while tools are registered; state is in More, Extras |

## Five decisions

1. **One page, hash routes, the core still owns its screens.** A tap sends the key tokens a key press would
   (`3Gy`), in one request. No second state machine in the page.
2. **Plain words come from the core where they are facts** (`view.notice`, `readback.question`, score reasons) and
   from `src/app/words.ts` where they are labels. Contract goldens were regenerated on purpose.
3. **One number.** The index "fit" still orders Find inside the core but is not shown; "skill match %" is one reason
   line of the score, not a second figure.
4. **Final steps ask in a dialog**, focus on "No", the yes button asleep for the same 600 ms as the key gate, a
   second tap ignored. `/api/claim` (rejected without asking) is removed.
5. **Extras are enhancers, off by default, in one place** (More, Extras): WebMCP agent tools and ui-sdk hints.
   Off, absent or failed means the plain page. agent-browser stays outside the repo.

Also: the bridge answers only its own pages (Host and Origin) and sends a CSP; agent tools can no longer read or
enter the fact lists; the Rive character and GSAP are not in the live app (the stepper carries state; less to load).

## What it rests on

- Nielsen's heuristics: recognition over recall (buttons, not vim keys), visibility of status (stepper, notice),
  error prevention (ask before final), help users recover (errors say what to do). nngroup.com/articles/ten-usability-heuristics
- Hick's law and progressive disclosure: one primary button per screen; filters, reasons and keys fold away.
- Fitts's law and touch: 44 px targets (Apple HIG; WCAG 2.2 SC 2.5.5; 2.5.8 asks 24 px), navigation at the thumb on phones.
- WCAG 2.2 AA: contrast 1.4.3, non-text contrast 1.4.11, focus visible 2.4.7, reflow 1.4.10, motion 2.3.3 with `prefers-reduced-motion`.
- Plain language (plainlanguage.gov, GOV.UK content design): short sentences, the person's words, no internal ids.
- Goal-gradient and peak-end, used honestly: three real steps, a calm "Sent, and written down", no streaks or counts we did not compute.
- WebMCP (Chrome early preview, `navigator.modelContext`; spec still moving): one adapter detects document and navigator.
- ui-sdk (`@ui-sdk/web`, beta, vercel-labs/ui): headless web components; used for one hint only, lazily.

## Design system (live/app.css)

| Token | Light | Dark | Use |
|---|---|---|---|
| bg / surface | #f5f3ee / #fff | #131312 / #1d1d1b | page / cards |
| ink / ink-2 | #1b1b18 / #55534b | #eeece6 / #b6b3aa | text / secondary |
| accent | #2348b5 | #a3bbff | the next step only |
| good / ask | #17663a / #8a4b00 | #84d9a4 / #f2b766 | always with words |

System fonts only (nothing is fetched); serif for page titles. Sizes 13 to 34 px. Motion: 220 ms rise on a new
place, a drawn tick on "Sent"; none under reduced motion.

## Rubric

Same scripts before and after (`docs/evidence/tools/`, Playwright + axe-core kept outside the repo; synthetic data).
Bar: every criterion 8 or more. Target: 1.1 × (12 × 8) = 105.6 of 120.

| # | Criterion | Observable test | Before | After |
|---|---|---|---|---|
| 1 | Path to done | phone, taps only, open to "Sent" | Today cannot start an application; 3 addresses to know → **3** | 4 taps, 0 addresses, 0 keys; survives reload → **9** |
| 2 | Reach by tap | actions with a visible control | 6 of 21 → **3** | 21 of 21 → **10** |
| 3 | Plain words | fixed list of 41 jargon terms, desktop | 220 hits, 22 kinds → **1** | 21 hits, 1 kind (his own file name in a source line) → **9** |
| 4 | Empty and failed states | name a next step | 0 of 5 → **1** | 5 of 5; wrong file and lost contact say what to do → **9** |
| 5 | One score, no conflicts | numbers on screen; contradicting messages | 3 numbers, 2 scales, 3 conflicts → **2** | 1 number, reasons sum to it, 0 conflicts → **9** |
| 6 | Phone, 375 px | overflow; targets ≥ 44 px | 0 overflow; 2 of 432; keyboard-only → **2** | 0 overflow; 532 of 534 (24 px: all) → **9** |
| 7 | Accessibility | axe WCAG 2.2 AA nodes, landmarks, Tab | 154 nodes; no nav; Tab swallowed → **2** | 0 nodes on 48 states; nav and h1 on all; Tab free → **9** |
| 8 | Motion | running animations under reduced motion | 0 → **8** | 0; motion only on a new place and "Sent" → **9** |
| 9 | Orientation | shared nav; reload keeps place; title matches | 0 of 8 screens; header wrong after reload → **2** | 12 of 12; reload and back keep place → **9** |
| 10 | First run | empty home to a scored list without a shell | shell script and env vars only → **1** | lands on Welcome; 2 files picked in the page; demo with no arguments → **8** |
| 11 | Safety and honesty | final steps ask; nothing false on screen | one page rejected with no question; false undo; false badge → **4** | all ask by value; gate; bridge guard; badge only when true → **9** |
| 12 | Harmony | colours outside tokens; text under 13 px; accents | 3 hard-coded (dark mode breaks); 9.7 % small text → **5** | 0 of 28; 0 %; one accent → **8** |
| | **Total** | | **34** | **107** |

10 is scored 8, not higher: starting the app still needs a terminal, and a jobs file has to come from somewhere.
12 is partly taste. 6 and 7 were measured in Chromium only, with no real phone and no screen reader.

Evidence: `docs/evidence/before/` and `docs/evidence/after/` (summaries, walk, keyboard, first run, extras, a few
screenshots). The full screenshot sets (34 before, 69 after: desktop and phone, light and dark) are in the session
scratch folder `redesign/shots/`.

## Extras

```mermaid
flowchart LR
  M["More, Extras<br/>two switches, stored locally"] -->|on| X{"extra(on, load, apply)"}
  M -->|off| N[plain page: nothing loaded]
  X -->|load fails| N
  X -->|ok| W["WebMCP tools: badge<br/>ui-sdk: hint on the lock"]
```

- ui-sdk: `@ui-sdk/web` and `@ui-sdk/core` 0.1.0-beta.3, exact pins, dynamic import, one lazy chunk (about 36 kB
  gzip). `check-dist` proves it is never in or reachable from an entry chunk.
- agent-browser 0.42.0: not in package.json, lockfile or CI. `scripts/smoke-agent-browser.sh` skips when it is
  absent or another version; its WebMCP half prints "skip" without the browser flag.

## Not done

- No packaged, double-click app; no way to make a jobs file inside the app.
- Find still orders by the index's own ranking inside the core; scoring every Find row with the Today score needs a core change.
- Voice hold-to-talk is wired but was not exercised (needs a microphone, ffmpeg and whisper).
- Tauri shell untouched; the proto page is unchanged.
