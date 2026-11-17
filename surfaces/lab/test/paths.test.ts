// Model-based path tests for the UI-only flow. XState v6's xstate/graph generates the shortest path to every state;
// each path is replayed here on a fresh actor (v6 moved the runner to @xstate/test; replaying needs no extra package).
import { describe, it, expect } from 'vitest';
import { createActor } from 'xstate';
import { getShortestPaths } from 'xstate/graph';
import { flow } from '../src/flow';
import { ACTIONS } from '../src/actions';
import { STATE_VIEW } from '../src/view';

const STATES = Object.keys(flow.config.states!);
// undo_fill without a field keeps the context as it is, so the traversal stays finite.
const shortest = getShortestPaths(flow, { events: { undo_fill: [{}] } });
const simple = shortest;
const desc = (p: (typeof shortest)[number]) => `Reaches state ${JSON.stringify(p.state.value)}: ${['xstate.init', ...p.steps.slice(1).map((s) => s.event.type)].join(' → ')}`;

describe('flow paths', () => {
  it('every state is reachable', () => {
    const reached = new Set([flow.config.initial as string, ...shortest.map((p) => p.state.value as string)]);
    expect([...reached].sort()).toEqual([...STATES].sort());
  });
  it('every state has a view entry', () => STATES.forEach((s) => expect(STATE_VIEW[s]).toBeDefined()));
  it('only one final-like state: followReady', () =>
    expect(STATES.filter((s) => !flow.config.states![s].on)).toEqual(['followReady']));

  for (const path of simple) {
    it(`path ${desc(path)}`, () => {
      const actor = createActor(flow).start();
      for (const s of path.steps.slice(1)) {
        actor.send(s.event);
        expect(actor.getSnapshot().value).toEqual(s.state.value);
        expect(STATE_VIEW[actor.getSnapshot().value as string]).toBeDefined();
      }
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
