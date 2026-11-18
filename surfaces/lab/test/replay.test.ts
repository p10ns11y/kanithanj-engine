// Replay controls: the tapped job is the one chosen; pause, stop and undo do not invent a choice.
import { describe, it, expect } from 'vitest';
import { action } from '../src/actions';
import { applyControl, blankPlayback, timelineLine, type Playback } from '../src/replay';
import type { CoreEvent } from '../src/contract';

const ev = (t: number): CoreEvent => ({ t, run_id: 'run-a', step: 'pick', status: 'done', system: 'det', si_used: false, confidence: null, model: null, escalated_from: null, cache: null, data: {} });
const events = [ev(1), ev(2)];

describe('timeline', () => {
  it('the blank screen is one sentence', () => expect(timelineLine(0)).toBe('The timeline is this run from the start.'));
  it('a started run says the steps arrive in order', () => expect(timelineLine(2)).toBe('The timeline is this run, one step at a time.'));
});

describe('controls', () => {
  const go = (p: Playback, name: string, id?: string) => applyControl(p, name, id, events, 'run-a');
  it('choose records the job that was tapped', () => {
    const p = go(blankPlayback(), 'choose', 'job-b');
    expect(p.acts).toEqual([action.choose('run-a', 'job-b')]);
  });
  it('choose with no job does not pick the first one', () => expect(go(blankPlayback(), 'choose').acts).toEqual([]));
  it('pause holds, stop ends, undo drops the last tap', () => {
    let p = go(blankPlayback(), 'choose', 'job-b');
    p = go(p, 'pause');
    expect(p.paused).toBe(true);
    expect(p.stopped).toBe(false);
    p = go(p, 'stop');
    expect(p.stopped).toBe(true);
    expect(p.shown).toBe(0);
    p = go(p, 'undo');
    expect(p.acts).toEqual([]);
    expect(p.paused).toBe(true);
  });
});
