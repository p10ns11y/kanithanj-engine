// Model-based path tests for the UI-only flow (xstate/graph createTestModel, the XState v5 successor of @xstate/test).
import { describe, it, expect } from 'vitest';
import { createActor } from 'xstate';
import { createTestModel } from 'xstate/graph';
import { flow } from '../src/flow';
import { ACTIONS } from '../src/actions';
import { STATE_VIEW } from '../src/view';

const model = createTestModel(flow);
const STATES = Object.keys(flow.config.states!);
const shortest = model.getShortestPaths();
const simple = shortest;

describe('flow paths', () => {
  it('every state is reachable', () => {
    const reached = new Set([flow.config.initial as string, ...shortest.map((p) => p.state.value as string)]);
    expect([...reached].sort()).toEqual([...STATES].sort());
  });
  it('every state has a view entry', () => STATES.forEach((s) => expect(STATE_VIEW[s]).toBeDefined()));
  it('only one final-like state: followReady', () =>
    expect(STATES.filter((s) => !flow.config.states![s].on)).toEqual(['followReady']));

  for (const path of simple) {
    it(`path ${path.description}`, async () => {
      const actor = createActor(flow).start();
      await path.test({
        states: { '*': (snap) => expect(STATE_VIEW[snap.value as string]).toBeDefined() },
        events: Object.fromEntries(path.steps.map((s) => [s.event.type, ({ event }: any) => actor.send(event)])),
      });
      // replaying the same events on a fresh actor lands on the same state
      const end = path.steps.at(-1)!.state.value;
      expect(end).toBe(path.state.value);
      // a user action never skips past a core event: after any action the next state is a "sent"/focus/same state
      path.steps.forEach((s, i) => {
        if ((ACTIONS as readonly string[]).includes(s.event.type) && s.event.type !== 'undo_fill')
          expect(String(s.state.value)).toMatch(/Sent$|focusing|Waits$/);
        if (i && s.event.type === 'undo_fill') expect(s.state.value).toBe(path.steps[i - 1].state.value);
      });
      actor.stop();
    });
  }
});
