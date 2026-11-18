// KSP-55 round screen: one next tap per wait, at most 5 taps for the loop, submit only by the person,
// score rows with marks and per-layer why exactly as received. Synthetic rows only.
import { describe, it, expect, beforeAll } from 'vitest';
import { parseStream, type CoreEvent } from '../src/contract';
import { action } from '../src/actions';
import { screen, render, TAPS, LANE_TAG } from '../src/screen';
import { rowMarks, rowWhy } from '../src/view';
import { RAW } from './fixture';

let ev: CoreEvent[] = [];
beforeAll(() => { ev = parseStream(RAW); });
const at = (t: number) => ev.filter((e) => e.t <= t);
const pick = (data: any): CoreEvent => ({ t: 2.3, run_id: 'run-x', step: 'pick', status: 'running', system: 's1', si_used: false, confidence: 0.9, model: null, escalated_from: null, cache: null, data });
const ROWS = [
  { id: 'a', firm: 'Synth A', role: 'Engineer', thin: true, preference: { score: 0.8, coverage: 1, factors_used: ['flow'], unknown_factors: [] },
    general: { score: 0.5, coverage: 0.25, factors_used: ['hire_likelihood'], unknown_factors: ['skill_match'] }, combined: { score: 0.65, coverage: 0.625, factors_used: ['preference.flow'] } },
  { id: 'b', firm: 'Synth <B>', role: 'Dev', vetoed: true, work_rights: 'pending', general: { score: null, coverage: 0 } },
];

describe('next tap', () => {
  it.each([[2.3, 'choose'], [13.4, 'approve_answer'], [20.2, 'show_field'], [22.4, 'confirm_submitted']])('t=%s -> %s', (t, a) =>
    expect(screen(at(t as number), []).next?.action).toBe(a));
  it.each([0.4, 4.0, 8.8, 14.8, 16.5, 21.6, 23.8, 28])('no tap while the core works or after it ends (t=%s)', (t) => expect(screen(at(t), []).next).toBeNull());
  it('a tap already sent is not asked again', () => expect(screen(at(2.3), [action.choose('run-0007', 'j1')]).next).toBeNull());
  it('the whole loop needs at most 5 taps', () => {
    const asked = new Set<string>();
    for (const t of [...new Set(ev.map((e) => e.t))]) { const n = screen(at(t), []).next; if (n) asked.add(n.action); }
    expect(asked.size).toBeLessThanOrEqual(5);
    expect([...asked]).toEqual(['choose', 'approve_answer', 'show_field', 'confirm_submitted']);
  });
  it('submit is pressed by the person: the confirm wait is decided by you and labelled so', () => {
    const s = screen(at(22.4), []);
    expect(s.decider).toBe('you'); expect(s.submitBy).toBe('you'); expect(s.next?.label).toBe('I submitted it');
    expect(s.stations.find((x) => x.name === 'confirm')!.lanes).not.toContain('SI');
    for (const t of [...new Set(ev.map((e) => e.t))]) expect(screen(at(t), []).stations.find((x) => x.name === 'confirm')!.lanes).not.toContain('SI');
  });
  it('tap labels and lane tags', () => {
    expect(Object.fromEntries(Object.entries(TAPS).map(([k, v]) => [k, v.label]))).toEqual({ ranked: 'Choose this job', answerWaits: 'Approve answer', fieldWaits: 'Show me the field', confirmWaits: 'I submitted it' });
    expect(LANE_TAG).toEqual({ det: 'rule', s1: 'quick', s2: 'SI', you: 'you' });
  });
});

describe('stations', () => {
  it('done / now / later around the current station', () =>
    expect(screen(at(13.4), []).stations.map((s) => [s.name, s.status])).toEqual([['find', 'done'], ['pick', 'done'], ['why', 'done'], ['pack', 'now'], ['apply', 'later'], ['confirm', 'later'], ['followup', 'later']]));
  it('lanes as tags', () => expect(screen(ev, []).stations.find((s) => s.name === 'apply')!.lanes).toEqual(['quick', 'SI']));
});

describe('rows, marks and why as received', () => {
  it('marks are read, never derived', () => {
    expect(rowMarks(ROWS[0])).toEqual(['thin']);
    expect(rowMarks(ROWS[1])).toEqual(['veto', 'pending']);
    expect(rowMarks({ thin: 'yes', vetoed: 1, work_rights: 'fail' })).toEqual([]);
  });
  it('why per layer, missing lists empty', () => {
    expect(rowWhy(ROWS[0])).toEqual({ preference: { used: ['flow'], unknown: [] }, general: { used: ['hire_likelihood'], unknown: ['skill_match'] }, combined: { used: ['preference.flow'], unknown: [] } });
    expect(rowWhy({})).toEqual({ preference: { used: [], unknown: [] }, general: { used: [], unknown: [] }, combined: { used: [], unknown: [] } });
  });
  it('screen rows carry text, marks and why', () => {
    const s = screen([...at(2.0), pick({ phase: 'hint', ranked: ROWS })], []);
    expect(s.rows.map((r) => [r.id, r.text, r.marks])).toEqual([
      ['a', { preference: '80 out of 100, 100% of the inputs known', general: '50 out of 100, 25% of the inputs known', combined: '65 out of 100, 63% of the inputs known' }, ['thin']],
      ['b', { preference: 'not sent', general: 'unknown', combined: 'not sent' }, ['veto', 'pending']]]);
  });
});

describe('render', () => {
  it('golden: pick with scores', () => expect(render(screen([...at(2.0), pick({ phase: 'hint', ranked: ROWS })], []))).toMatchSnapshot());
  it('golden: why station opens the why panel', () => expect(render(screen(at(5.8), []))).toMatchSnapshot());
  it('golden: confirm', () => expect(render(screen(at(22.4), []))).toMatchSnapshot());
  it('golden: end, no button', () => expect(render(screen(ev, []))).toMatchSnapshot());
  it('the blank first screen explains the timeline and offers pause, stop and undo', () => {
    const h = render(screen([], []));
    expect(h).toContain('The timeline is this run from the start.');
    expect(h).toContain('data-action="pause"');
    expect(h).toContain('data-action="stop"');
    expect(h).toContain('data-action="undo"');
    expect(h).toContain('Rules');
    expect(h).toContain('Quick hint');
    expect(h).toContain('SI thinking');
  });
  it('Choose this job is on that card, in plain words', () => {
    const h = render(screen([...at(2.0), pick({ phase: 'hint', ranked: ROWS })], []));
    expect(h).toContain('data-action="choose" data-id="a"');
    expect(h).toContain('data-action="choose" data-id="b"');
    expect(h).toContain('80 out of 100, 100% of the inputs known');
    expect(h).not.toMatch(/\d\.\d{3} \(\d+% known\)/);
    expect(h).not.toContain('>rule<');
    expect(h).not.toContain('>quick<');
    expect(h).not.toContain('>SI<');
    expect(h).not.toContain('>you<');
  });
  it('escapes text from the stream', () => {
    const h = render(screen([...at(2.0), pick({ phase: 'hint', ranked: [{ ...ROWS[1], role: '"&"', why: 0 }] })], []));
    expect(h).toContain('Synth &lt;B&gt;'); expect(h).toContain('&quot;&amp;&quot;'); expect(h).not.toContain('<B>');
  });
});
