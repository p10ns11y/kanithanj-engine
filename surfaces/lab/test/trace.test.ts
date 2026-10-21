// Step trace model: segments from events only, seek-safe progress. Uses the core fixture.
import { describe, it, expect, beforeAll } from 'vitest';
import { parseStream, type CoreEvent } from '../src/contract';
import { segments, eventsAt, progressAt, span } from '../src/trace';
import { screen } from '../src/screen';
import { RAW } from './fixture';

let ev: CoreEvent[] = [];
beforeAll(() => { ev = parseStream(RAW); });
const e = (t: number, step: string, status = 'running', system: any = 'det'): CoreEvent =>
  ({ t, run_id: 'r', step, status, system, si_used: false, confidence: null, model: null, escalated_from: null, cache: null, data: {} });

describe('segments', () => {
  it('one per step, in order, with start/end, lanes and waits', () => {
    const s = segments(ev);
    expect(s.map((x) => x.step)).toEqual(['find', 'pick', 'why', 'pack', 'apply', 'confirm', 'followup']);
    expect(s[0]).toEqual({ step: 'find', start: 0.4, end: 2.0, lanes: ['rule'], waits: false });
    expect(s[1]).toEqual({ step: 'pick', start: 2.3, end: 4.0, lanes: ['quick', 'you'], waits: false });
    expect(s.find((x) => x.step === 'pack')!.waits).toBe(true);
    expect(s.find((x) => x.step === 'apply')!.lanes).toEqual(['rule', 'quick', 'SI']);
  });
  it('maps every system to a lane tag, once each', () =>
    expect(segments([e(1, 'a', 'running', 'det'), e(2, 'a', 'done', 's1'), e(3, 'a', 'needs_user', 's2'), e(4, 'a', 'done', 'human'), e(5, 'a', 'done', 'det')]))
      .toEqual([{ step: 'a', start: 1, end: 5, lanes: ['rule', 'quick', 'SI', 'you'], waits: true }]));
  it('no events, no segments', () => expect(segments([])).toEqual([]));
});

describe('seek', () => {
  it('eventsAt includes the event at t', () => expect(eventsAt([e(1, 'a'), e(2, 'b')], 1).map((x) => x.step)).toEqual(['a']));
  it('forward and back land on the same screen', () => {
    for (const t of [3, 13.4, 22.4]) {
      const fwd = screen(eventsAt(ev, t), []);
      eventsAt(ev, 28);
      expect(screen(eventsAt(ev, t), [])).toEqual(fwd);
    }
  });
  it('progress per segment, clamped, instant segments step', () => {
    const s = segments([e(1, 'a'), e(3, 'a'), e(4, 'b')]);
    expect(progressAt(s, 0)).toEqual([0, 0]);
    expect(progressAt(s, 2)).toEqual([0.5, 0]);
    expect(progressAt(s, 4)).toEqual([1, 1]);
    expect(progressAt(s, 3.9)).toEqual([1, 0]);
  });
  it('span covers the run', () => {
    expect(span(segments(ev))).toEqual({ start: 0.4, end: ev.at(-1)!.t });
    expect(span([])).toEqual({ start: 0, end: 0 });
  });
});
