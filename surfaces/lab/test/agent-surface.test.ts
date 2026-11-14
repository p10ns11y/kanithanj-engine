// Agent surface: four tools, none can tap. Every wait stays the person's. Synthetic fixture only.
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { parseStream, type CoreEvent } from '../src/contract';
import { ACTIONS } from '../src/actions';
import { screen, type Screen } from '../src/screen';
import { tools, snapshot, type Port, type LabTool } from '../src/agent-surface';
import { RAW } from './fixture';

let ev: CoreEvent[] = [];
beforeAll(() => { ev = parseStream(RAW); });
const at = (t: number) => screen(ev.filter((e) => e.t <= t), []);

function port(s: () => Screen, clock = 10, onScreen = true) {
  const p = { getScreen: s, clock: () => clock, point: vi.fn(() => onScreen), seek: vi.fn() };
  return { p: p as Port & typeof p, t: Object.fromEntries(tools(p).map((x) => [x.name, x])) as Record<LabTool['name'], LabTool> };
}

describe('names and hints', () => {
  it('exactly four tools, none named like a user action', () => {
    const { t } = port(() => at(2.3));
    expect(Object.keys(t)).toEqual(['lab_snapshot', 'lab_why', 'lab_point', 'lab_seek']);
    for (const n of Object.keys(t)) expect(ACTIONS as readonly string[]).not.toContain(n);
  });
  it('hints are exact: two read-only, two view-only, all untrusted', () => {
    const { t } = port(() => at(2.3));
    expect(Object.fromEntries(Object.values(t).map((x) => [x.name, x.annotations]))).toEqual({
      lab_snapshot: { readOnlyHint: true, untrustedContentHint: true },
      lab_why: { readOnlyHint: true, untrustedContentHint: true },
      lab_point: { readOnlyHint: false, destructiveHint: false, untrustedContentHint: true },
      lab_seek: { readOnlyHint: false, destructiveHint: false, untrustedContentHint: true },
    });
  });
  it('descriptors are stable', () => {
    const { t } = port(() => at(2.3));
    expect(Object.values(t).map(({ run, ...d }) => d)).toMatchSnapshot();
  });
  it('the port has no tap', () => {
    const { p } = port(() => at(2.3));
    // @ts-expect-error the agent surface cannot reach tap()
    expect(p.tap).toBeUndefined();
  });
});

describe('lab_snapshot', () => {
  it('is the screen as data, with no action name anywhere', () => {
    const s = at(2.3);
    const { t } = port(() => s);
    const r = t.lab_snapshot.run({}) as any;
    expect(r.ok).toBe(true);
    expect(r.data.next).toEqual({ label: 'Choose this job', by: 'you' });
    expect(r.data.submitBy).toBe('you');
    expect(r.data.state).toBe('ranked');
    expect(r.data.rows).toEqual(s.rows);
    expect(r.data).not.toHaveProperty('lanesCopy');
    expect(JSON.parse(JSON.stringify(r.data))).toEqual(r.data);
    const text = JSON.stringify(r.data);
    for (const a of ACTIONS) expect(text).not.toContain(`"${a}"`);
  });
  it.each([2.3, 13.4, 20.2, 22.4])('no action name at any wait (t=%s)', (time) => {
    const text = JSON.stringify(snapshot(at(time)));
    for (const a of ACTIONS) expect(text).not.toContain(`"${a}"`);
  });
  it('next is null while the core works', () => expect(snapshot(at(4.0)).next).toBeNull());
});

describe('lab_why', () => {
  it('returns one row as sent', () => {
    const s = at(2.3), row = s.rows[0];
    const { t } = port(() => s);
    expect(t.lab_why.run({ id: row.id })).toEqual({ ok: true, data: { id: row.id, firm: row.firm, role: row.role, marks: row.marks, text: row.text, why: row.why } });
  });
  it('unknown or missing id is an error, not a throw', () => {
    const { t } = port(() => at(2.3));
    expect(t.lab_why.run({ id: 'nope' })).toEqual({ ok: false, error: 'no row nope' });
    expect(t.lab_why.run(undefined)).toEqual({ ok: false, error: 'no row undefined' });
  });
});

describe('lab_point', () => {
  it('points at next only when there is a next', () => {
    const a = port(() => at(2.3));
    expect(a.t.lab_point.run({ target: 'next' })).toEqual({ ok: true, data: { pointed: 'next' } });
    expect(a.p.point).toHaveBeenCalledWith('next');
    const b = port(() => at(4.0));
    expect(b.t.lab_point.run({ target: 'next' })).toEqual({ ok: false, error: 'nothing to point at: next' });
    expect(b.p.point).not.toHaveBeenCalled();
  });
  it('points at a known card only', () => {
    const s = at(2.3), id = s.rows[0].id;
    const { t, p } = port(() => s);
    expect(t.lab_point.run({ target: `card:${id}` })).toEqual({ ok: true, data: { pointed: `card:${id}` } });
    expect(p.point).toHaveBeenCalledWith(`card:${id}`);
    for (const target of ['card:nope', 'nope', id, 7, undefined]) expect(t.lab_point.run({ target }).ok).toBe(false);
    expect(t.lab_point.run(undefined)).toEqual({ ok: false, error: 'nothing to point at: undefined' });
    expect(p.point).toHaveBeenCalledTimes(1);
  });
  it('reports when the page could not find it', () => {
    const { t } = port(() => at(2.3), 10, false);
    expect(t.lab_point.run({ target: 'next' })).toEqual({ ok: false, error: 'not on screen: next' });
  });
});

describe('lab_seek', () => {
  it.each([[3, 3], [0, 0], [-2, 0], [10, 10], [99, 10]])('t=%s -> %s, never past now', (t, to) => {
    const x = port(() => at(2.3), 10);
    expect(x.t.lab_seek.run({ t })).toEqual({ ok: true, data: { t: to } });
    expect(x.p.seek).toHaveBeenCalledWith(to);
  });
  it.each([['3'], [NaN], [Infinity], [undefined]])('rejects %s', (t) => {
    const x = port(() => at(2.3));
    expect(x.t.lab_seek.run({ t })).toEqual({ ok: false, error: 't must be a number' });
    expect(x.p.seek).not.toHaveBeenCalled();
  });
  it('rejects a missing input', () => expect(port(() => at(2.3)).t.lab_seek.run(undefined).ok).toBe(false));
});

describe('no tool changes what the person decides', () => {
  it('running every tool leaves the screen state unchanged', () => {
    const s = at(2.3), id = s.rows[0].id;
    const { t } = port(() => s);
    const before = JSON.stringify(s);
    t.lab_snapshot.run({}); t.lab_why.run({ id }); t.lab_point.run({ target: 'next' }); t.lab_seek.run({ t: 1 });
    expect(JSON.stringify(s)).toBe(before);
  });
});
