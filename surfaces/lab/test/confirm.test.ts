import { describe, it, expect } from 'vitest';
import { queue, label, key, render, startUi, type Profile, type Claim } from '../src/profile/confirm';

const cl = (id: string, predicate: string, value: string, status = 'check'): Claim =>
  ({ id, predicate, value, status, tier: null, evidence: [{ source: 'linkedin:x', locator: 'Positions.csv row 1', quote: `q<${value}>` }] });
const P: Profile = {
  counts: { check: 4, verified: 2, rejected: 1 },
  entities: [
    { subject: 'project:lab', kind: 'project', claims: [cl('p:repo', 'repo', 'https://github.com/synthetic-dev/lab')] },
    { subject: 'skill:rust', kind: 'skill', claims: [cl('s:rust', 'declared', 'Rust', 'verified')] },
    { subject: 'role:b:lead:2019-04', kind: 'role', claims: [
      cl('r:company', 'company', 'Bluefjord AB', 'verified'), cl('r:title', 'title', 'Engineering Team Lead'),
      cl('r:start', 'start', '2019-04'), cl('r:end', 'end', '2020-06', 'rejected'), cl('r:end2', 'end', '')] },
    { subject: 'skill:ts', kind: 'skill', claims: [cl('s:ts', 'declared', 'TypeScript')] },
  ],
};

describe('queue', () => {
  it('puts open entities first by kind, open claims only', () => {
    expect(queue(P, false).map((x) => x.claim.id)).toEqual(['r:title', 'r:start', 'r:end2', 's:ts', 'p:repo']);
  });
  it('show all keeps done entities after open ones', () => {
    const ids = queue(P, true).map((x) => x.claim.id);
    expect(ids).toEqual(['r:company', 'r:title', 'r:start', 'r:end', 'r:end2', 's:ts', 'p:repo', 's:rust']);
  });
  it('keeps source order inside the same kind', () => {
    const two: Profile = { counts: {}, entities: [
      { subject: 'skill:b', kind: 'skill', claims: [cl('b', 'declared', 'B')] },
      { subject: 'skill:a', kind: 'skill', claims: [cl('a', 'declared', 'A')] }] };
    expect(queue(two, false).map((x) => x.claim.id)).toEqual(['b', 'a']);
    const missing: Profile = { counts: {}, entities: [{ subject: 'skill:m', kind: 'skill', claims: [cl('m', 'declared', 'M', 'missing')] }] };
    expect(queue(missing, false)).toHaveLength(1);
  });
});

describe('label', () => {
  it('roles skip rejected values and show open ends as present', () => {
    expect(label(P.entities[2])).toBe('Engineering Team Lead at Bluefjord AB (2019-04 to present)');
    const s = { subject: 'role:x', kind: 'role', claims: [cl('a', 'title', 'Old', 'superseded'), cl('b', 'title', 'New')] };
    expect(label(s)).toBe('New at  (present to present)');
  });
  it('projects and skills', () => {
    expect(label(P.entities[0])).toBe('lab');
    expect(label(P.entities[1])).toBe('Rust');
    expect(label({ subject: 'skill:none', kind: 'skill', claims: [] })).toBe('skill:none');
  });
});

describe('keys', () => {
  const f = cl('r:title', 'title', 'Engineering Team Lead');
  it('moves within bounds, gg and G', () => {
    let u = startUi();
    u = key(u, 'j', 3).ui; expect(u.cursor).toBe(1);
    u = key(u, 'ArrowDown', 3).ui; u = key(u, 'j', 3).ui; expect(u.cursor).toBe(2);
    u = key(u, 'k', 3).ui; expect(u.cursor).toBe(1);
    u = key(u, 'ArrowUp', 3).ui; u = key(u, 'ArrowUp', 3).ui; expect(u.cursor).toBe(0);
    u = key(u, 'G', 3).ui; expect(u.cursor).toBe(2);
    u = key(u, 'g', 3).ui; expect(u.pending).toBe('g');
    u = key(u, 'g', 3).ui; expect(u).toMatchObject({ cursor: 0, pending: '' });
    u = key({ ...u, cursor: 2 }, 'g', 3).ui; u = key(u, 'x', 3).ui; expect(u).toMatchObject({ cursor: 2, pending: '' });
    expect(key(startUi(), 'G', 0).ui.cursor).toBe(0);
  });
  it('a toggles show all and goes to the top', () => {
    const u = key({ ...startUi(), cursor: 2 }, 'a', 5).ui;
    expect(u).toMatchObject({ showAll: true, cursor: 0 });
    expect(key(u, 'a', 5).ui.showAll).toBe(false);
  });
  it('verbs need a focused claim and only request; the core decides', () => {
    expect(key(startUi(), 'y', 0).request).toBeUndefined();
    expect(key(startUi(), 'y', 1, f).request).toEqual({ id: 'r:title', event: 'VERIFY' });
    expect(key(startUi(), 'n', 1, f).request).toEqual({ id: 'r:title', event: 'REJECT' });
    expect(key(startUi(), 'o', 1, f).request).toEqual({ id: 'r:title', event: 'REOPEN' });
    expect(key(startUi(), 'q', 1, f)).toEqual({ ui: startUi() });
  });
  it('insert mode edits a draft and Enter sends a correction', () => {
    let u = key(startUi(), 'e', 1, f).ui;
    expect(u).toMatchObject({ mode: 'insert', draft: 'Engineering Team Lead' });
    expect(key(startUi(), 'i', 1, f).ui.mode).toBe('insert');
    u = key(u, 'Backspace', 1, f).ui; u = key(u, 'D', 1, f).ui;
    expect(u.draft).toBe('Engineering Team LeaD');
    expect(key(u, 'Shift', 1, f).ui).toEqual(u);
    const done = key(u, 'Enter', 1, f);
    expect(done.request).toEqual({ id: 'r:title', value: 'Engineering Team LeaD' });
    expect(done.ui).toMatchObject({ mode: 'normal', draft: '' });
    expect(key({ ...u, draft: 'Engineering Team Lead' }, 'Enter', 1, f).request).toBeUndefined();
    expect(key({ ...u, draft: '   ' }, 'Enter', 1, f).request).toBeUndefined();
    expect(key(u, 'Enter', 1).request).toBeUndefined();
    expect(key(u, 'Escape', 1, f)).toEqual({ ui: { ...u, mode: 'normal', draft: '' } });
    expect(key(u, 'j', 1, f).ui.draft).toBe('Engineering Team LeaDj');
  });
});

describe('render', () => {
  it('shows counts, mode, groups, the cursor and escaped evidence', () => {
    const h = render(P, startUi());
    expect(h).toContain('<span data-s="check">4 check</span><span data-s="verified">2 verified</span><span data-s="rejected">1 rejected</span><span data-s="superseded">0 superseded</span>');
    expect(h).toContain('NORMAL · j/k move');
    expect(h).toContain('<li class="pc-entity" data-kind="role">Engineering Team Lead at Bluefjord AB (2019-04 to present)</li><li class="pc-claim" data-status="check" aria-current="true"><span class="pc-pred">title</span>');
    expect(h).toContain('check · scores 0');
    expect(h).toContain('Positions.csv row 1 · “q&#60;Engineering Team Lead&#62;”');
    expect(h).toContain('(open-ended)');
    expect(h.match(/pc-entity/g)).toHaveLength(3);
    expect(h.match(/aria-current/g)).toHaveLength(1);
  });
  it('insert mode, unknown status, no evidence, empty queue', () => {
    const h = render(P, { ...startUi(), mode: 'insert', draft: 'a<b' });
    expect(h).toContain('<p class="pc-mode" data-mode="insert">INSERT · a&#60;b▏');
    const odd: Profile = { counts: {}, entities: [{ subject: 'skill:x', kind: 'skill', claims: [{ ...cl('x', 'declared', 'X', 'missing'), status: 'missing', evidence: [] }] }] };
    expect(render(odd, startUi())).toContain('<span class="pc-status">missing</span></li>');
    const weird: Profile = { counts: {}, entities: [{ subject: 's', kind: 'skill', claims: [cl('w', 'declared', 'W', 'odd&')] }] };
    expect(render(weird, { ...startUi(), showAll: true })).toContain('<span class="pc-status">odd&#38;</span>');
    expect(render({ counts: {}, entities: [] }, startUi())).toContain('<span data-s="check">0 check</span>');
    expect(render({ counts: {}, entities: [] }, startUi())).toContain('Nothing left to confirm.');
  });
});

describe('confirm: exact shapes', () => {
  it('startUi', () => {
    expect(startUi()).toEqual({ cursor: 0, mode: 'normal', draft: '', pending: '', showAll: false });
  });
  it('ArrowDown alone moves one', () => {
    expect(key(startUi(), 'ArrowDown', 5).ui.cursor).toBe(1);
  });
  it('no-op steps return the ui only', () => {
    const f = cl('x', 'title', 'T');
    expect(key({ ...startUi(), mode: 'insert', draft: 'T' }, 'Enter', 1, f)).toEqual({ ui: startUi() });
    expect(key(startUi(), 'y', 0)).toEqual({ ui: startUi() });
  });
  it('kind order puts roles before projects regardless of source order', () => {
    const p: Profile = { counts: {}, entities: [
      { subject: 'project:z', kind: 'project', claims: [cl('z', 'repo', 'u')] },
      { subject: 'project:y', kind: 'project', claims: [cl('y', 'repo', 'u')] },
      { subject: 'project:x', kind: 'project', claims: [cl('x', 'repo', 'u')] },
      { subject: 'role:r', kind: 'role', claims: [cl('r', 'title', 'T')] }] };
    expect(queue(p, false).map((x) => x.claim.id)).toEqual(['r', 'z', 'y', 'x']);
    expect(label({ subject: 'project:project:a', kind: 'project', claims: [] })).toBe('project:a');
    expect(label({ subject: 'role:x', kind: 'role', claims: [cl('a', 'end', '2020-01')] })).toBe(' at  (present to 2020-01)');
  });
  it('renders a whole list exactly', () => {
    const p: Profile = { counts: { verified: 1, rejected: 1, superseded: 1 }, entities: [
      { subject: 'skill:a', kind: 'skill', claims: [{ ...cl('a', 'declared', 'A', 'verified'), evidence: [] }, { ...cl('b', 'declared', 'B', 'rejected'), evidence: [] }] },
      { subject: 'skill:c', kind: 'skill', claims: [{ ...cl('c', 'declared', 'C', 'superseded'), evidence: [] }] }] };
    const ui = { ...startUi(), showAll: true, cursor: 1 };
    expect(render(p, ui).split('<ol class="pc-list">')[1]).toBe(
      '<li class="pc-entity" data-kind="skill">A</li>'
      + '<li class="pc-claim" data-status="verified"><span class="pc-pred">declared</span><span class="pc-val">A</span><span class="pc-status">verified</span></li>'
      + '<li class="pc-claim" data-status="rejected" aria-current="true"><span class="pc-pred">declared</span><span class="pc-val">B</span><span class="pc-status">rejected</span></li>'
      + '<li class="pc-entity" data-kind="skill">C</li>'
      + '<li class="pc-claim" data-status="superseded"><span class="pc-pred">declared</span><span class="pc-val">C</span><span class="pc-status">superseded</span></li></ol>');
  });
});
