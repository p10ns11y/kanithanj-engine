import { describe, it, expect, beforeAll } from 'vitest';
import type { CoreEvent } from '../src/contract';

import { parseStream } from '../src/contract';
import { selectView, eventType } from '../src/view';
import { RAW } from './fixture';

// Parsed in beforeAll, not at module load, so a throwing parser fails tests (a mutant kill).
let ev: CoreEvent[] = [];
beforeAll(() => { ev = parseStream(RAW); });
const at = (t: number) => ev.filter((e) => e.t <= t);

describe('view follows the stream only', () => {
  it('maps events to types', () => expect(eventType(ev[3])).toBe('pick.hint'));
  it('escalated events get a suffix', () => expect(eventType(ev.find((e) => e.escalated_from)!)).toBe('apply.thinking.escalated'));
  it.each([[0, 'idle'], [0.4, 'finding'], [2.0, 'found'], [2.3, 'ranked'], [4.0, 'chosen'], [8.8, 'reasoned'], [13.4, 'answerWaits'], [14.8, 'packed'],
    [16.0, 'prefilled'], [16.5, 'escalating'], [17.4, 'resolved'], [17.8, 'writing'], [20.2, 'fieldWaits'], [21.6, 'focused'], [22.4, 'confirmWaits'],
    [23.8, 'confirmed'], [25.6, 'followDrafting'], [28.0, 'followReady']])('t=%s -> %s', (t, s) => expect(selectView(at(t as number), []).state).toBe(s));
  it('reaches the end on the full stream', () => expect(selectView(ev, []).station).toBe('followup'));
  it('same input, same output', () => expect(selectView(at(17.4), [])).toEqual(selectView(at(17.4), [])));
  it('lanes come from the system field', () => {
    const v = selectView(ev, []);
    expect(v.who.pick).toEqual(['s1', 'you']);
    expect(v.who.apply).toEqual(['s1', 's2']);
    expect(v.who.confirm).toEqual(['you']);
  });
  it('S2 calls and cache hits are counted from the stream', () => {
    const v = selectView(ev, []);
    expect(v.s2calls).toBe(ev.filter((e) => e.si_used && e.data.phase === 'thinking').length);
    expect(v.s2hits).toBe(1);
  });
  it('unknown event types are ignored, not invented', () => {
    const v = selectView([...at(2.0), { ...ev[0], t: 2.1, step: 'mystery', status: 'done' }], []);
    expect(v.state).toBe('found');
  });
  it('user copy says SI, never banned words', async () => {
    const { COPY } = await import('../src/view');
    const text = JSON.stringify(COPY);
    expect(text).not.toMatch(/\bAI\b|\bgate\b|\bdemo\b/i);
  });
});
