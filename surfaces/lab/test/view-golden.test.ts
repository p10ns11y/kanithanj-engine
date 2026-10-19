// Golden view: what the lab paints at every event time of the fixture, plus each user action at its wait.
import { describe, it, expect, beforeAll } from 'vitest';
import type { CoreEvent } from '../src/contract';

import { parseStream, parseEvent } from '../src/contract';
import { selectView, STATE_VIEW, COPY, STATIONS } from '../src/view';
import { action } from '../src/actions';
import { RAW, LINES, TIMES } from './fixture';

// Parsed in beforeAll, not at module load, so a throwing parser fails tests (a mutant kill).
let ev: CoreEvent[] = [];
beforeAll(() => { ev = parseStream(RAW); });
const at = (t: number) => ev.filter((e) => e.t <= t);

describe('golden view', () => {
  for (const t of [0, ...TIMES]) it(`t=${t}`, () => expect(selectView(at(t), [])).toMatchSnapshot());
  it.each([[2.3, action.choose('run-0007', 'j1')], [13.4, action.approve_answer('run-0007', 'incident')],
    [16.0, action.undo_fill('run-0007', 'phone')], [20.2, action.show_field('run-0007', 'start_date')],
    [22.4, action.confirm_submitted('run-0007')], [22.4, action.not_yet('run-0007')]])('t=%s with %o', (t, a) =>
    expect(selectView(at(t as number), [a as any])).toMatchSnapshot());
  it('stations never go backwards over the replay', () => {
    let last = -1;
    for (const t of TIMES) { const i = STATIONS.indexOf(selectView(at(t), []).station); expect(i).toBeGreaterThanOrEqual(last); last = i; }
  });
  it('every wait copy belongs to a state that waits on you', () =>
    Object.keys(COPY.waits).forEach((s) => expect(STATE_VIEW[s].decider).toBe('you')));
  it('contract errors name the field', () => {
    for (const k of ['t', 'run_id', 'step', 'status', 'system', 'si_used', 'confidence', 'model', 'escalated_from', 'cache', 'data']) {
      const o: any = { ...LINES[0] }; delete o[k];
      expect(() => parseEvent(o)).toThrow(`event missing ${k}`);
    }
    expect(() => parseEvent({ ...LINES[0], system: 'x' })).toThrow('bad system x');
  });
  it('blank lines are skipped', () => expect(parseStream(`\n${RAW}\n  \n`)).toHaveLength(LINES.length));
});
