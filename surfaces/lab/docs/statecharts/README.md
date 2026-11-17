# Statecharts: where the live app's state lives

Two places where state is held by more than one layer (core record, bridge, page, browser, a second tab) are modelled
in TLA+, checked with TLC, and drawn with the pstack `statechart` skill (Lauren Tan, MIT,
https://github.com/cursor/plugins/tree/main/pstack). Each model runs twice: `FIXED = FALSE` is the behaviour before
commit 87ed16a, `FIXED = TRUE` is now. The live code keeps the same rules as XState v6 machines in
`src/live/machines.ts`, and `test/live-machines.test.ts` replays every bug path below against them.

| Model | Rule | Before 87ed16a | Now |
|---|---|---|---|
| Apply | The page says "Sent" only when the record says sent (SentIsTrue) | breaks in 3 steps | holds, except a page left open while the app restarts on another store, until the page is read again (the link machine now re-reads on restart) |
| Apply | "Did you press Submit?" shows only for an opened application (SubmitStepIsTrue) | breaks in 2 steps | same exception as above |
| Apply | One job has one record (OneRecord) | breaks in 4 steps | holds |
| Apply | One job is marked sent at most once (SentOnce) | breaks in 5 steps | holds |
| Question | A yes only rejects the fact whose question you read (YesMeansWhatYouRead) | breaks in 3 steps (two tabs) | holds |

## Now: one job's application

```mermaid
stateDiagram-v2
  direction LR
  state "Page" as P {
    o: Open the job page
    w: Did you press Submit?
    s: Sent
    [*] --> o
    o --> w: you open the job page
    w --> s: you say you sent it [when the record has it opened]
    w --> o: you say you sent it [the core refuses: read again]
    w --> o: the page is read again [nothing recorded]
    s --> o: the page is read again [nothing recorded]
  }
```

## Now: a final question with two tabs

```mermaid
stateDiagram-v2
  closed --> settling: a final question is asked
  settling --> settling: you say yes [held: still being read]
  settling --> ready: 600 ms
  ready --> settling: another tab asks a different question
  ready --> answering: you say yes [the core still asks the same question]
  settling --> answering: you say no
  ready --> answering: you say no
  answering --> closed: the core has the answer
```

The full charts TLC drew are `Apply-*.mmd` and `Question-*.mmd`; each report gives the shortest path to every rule
that breaks. The Question charts hide the steps where a tab only redraws (no bug path uses them).

## Run again

```sh
statechart Apply.tla --config Apply-true.cfg --view apply-view.ts --out out-apply
statechart Question.tla --config Question-true.cfg --view question-view.ts --out out-question
```

`statechart` is `skills/statechart/scripts/statechart` in pstack; it needs Node 22.18 or later (`mise x node@24 --`)
and installs Java and TLC with mise on its first run.
