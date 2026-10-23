import { describe, it, expect } from 'vitest';
import { key, render, detail, cover, visible, startUi, type Today, type Row } from '../src/today/today';

const row = (id: number, title: string, company: string, region: string, extra: Partial<Row> = {}): Row => ({
  id, url: `https://jobs.example/${id}`, company, title, location: region === 'SE' ? 'Stockholm' : 'Berlin', region, age_days: 3, score: 80 - id,
  reasons: ['+25 fullstack/product/frontend title', '+10 region SE (geo mix SE40/EU20/US40)'], pending: [],
  match: { skill_match: 0.44, missing: ['PostgreSQL'], items: [
    { text: '5+ years <TypeScript>', class: 'required', years: 5, years_ok: true, status: 'covered', points: 1,
      covers: [{ skill: 'TypeScript', claim: 'project:lab:language', tier: 'proven', points: 1, unverified: null }] },
    { text: 'PostgreSQL', class: 'required', years: null, years_ok: null, status: 'missing', points: 0,
      covers: [{ skill: 'PostgreSQL', claim: null, tier: 'missing', points: 0, unverified: null }] },
    { text: 'Rust', class: 'nice', years: 3, years_ok: false, status: 'missing', points: 0,
      covers: [{ skill: 'Rust', claim: null, tier: 'missing', points: 0, unverified: 'skill:rust:declared' }] }] },
  ...extra,
});
const T: Today = { as_of: '2026-10-23', considered: 8, passed_filters: 4, shown: 2, by_region: { SE: 1, EU: 1 },
  rows: [row(1, 'Senior Product Engineer', 'Synthwave', 'SE'), row(2, 'Full-Stack Engineer, Agents', 'Orbitkit', 'EU', { age_days: null, pending: ['posted date unknown'], match: { skill_match: 1, missing: [], items: [] } })] };

describe('today keys', () => {
  it('moves with j/k/arrows, gg, G, within bounds', () => {
    let u = startUi();
    expect(u).toEqual({ cursor: 0, open: false, why: false, mode: 'normal', query: '', pending: '' });
    u = key(u, 'j', 3).ui; expect(u.cursor).toBe(1);
    expect(key(startUi(), 'ArrowDown', 3).ui.cursor).toBe(1);
    u = key(u, 'k', 3).ui; expect(u.cursor).toBe(0);
    u = key(u, 'ArrowUp', 3).ui; expect(u.cursor).toBe(0);
    expect(key({ ...u, cursor: 2 }, 'ArrowUp', 3).ui.cursor).toBe(1);
    u = key(u, 'G', 3).ui; expect(u.cursor).toBe(2);
    u = key(u, 'j', 3).ui; expect(u.cursor).toBe(2);
    u = key(u, 'g', 3).ui; expect(u.pending).toBe('g');
    expect(key(u, 'g', 3).ui).toMatchObject({ cursor: 0, pending: '' });
    expect(key(u, 'x', 3).ui).toMatchObject({ cursor: 2, pending: '' });
    expect(key(startUi(), 'G', 0).ui.cursor).toBe(0);
  });
  it('open, why, back, and effects need a focused row', () => {
    const r = T.rows[0];
    expect(key(startUi(), 'Enter', 0).ui).toEqual(startUi());
    expect(key(startUi(), 'Enter', 1, r).ui.open).toBe(true);
    expect(key(startUi(), 'l', 1, r).ui.open).toBe(true);
    const w = key(startUi(), 'w', 1, r).ui;
    expect(w).toMatchObject({ open: true, why: true });
    expect(key(w, 'w', 1, r).ui.why).toBe(false);
    expect(key(w, 'h', 1, r).ui).toMatchObject({ open: false, why: false });
    expect(key(w, 'Escape', 1, r).ui).toMatchObject({ open: false, why: false });
    expect(key(startUi(), 'o', 1, r)).toEqual({ ui: startUi(), effect: { open: 'https://jobs.example/1' } });
    expect(key(startUi(), 'o', 0).effect).toBeUndefined();
    expect(key(startUi(), 'R', 0)).toEqual({ ui: startUi(), effect: { refresh: true } });
    expect(key(startUi(), 'q', 1, r)).toEqual({ ui: startUi() });
  });
  it('search mode types a query; Enter keeps it, Esc clears it', () => {
    let u = key({ ...startUi(), cursor: 1 }, '/', 3).ui;
    expect(u).toMatchObject({ mode: 'search', query: '' });
    u = key(u, 'o', 3).ui; u = key(u, 'r', 3).ui; u = key(u, 'x', 3).ui; u = key(u, 'Backspace', 3).ui;
    expect(u.query).toBe('or');
    expect(key(u, 'Shift', 3).ui).toEqual(u);
    expect(key(u, 'Enter', 3).ui).toMatchObject({ mode: 'normal', query: 'or', cursor: 0 });
    expect(key(u, 'Escape', 3).ui).toMatchObject({ mode: 'normal', query: '', cursor: 0 });
  });
});

describe('today view', () => {
  it('filters visible rows by all words', () => {
    expect(visible(T, '').map((r) => r.id)).toEqual([1, 2]);
    expect(visible(T, 'ORBIT  eu').map((r) => r.id)).toEqual([2]);
    expect(visible(T, 'stockholm product').map((r) => r.id)).toEqual([1]);
    expect(visible(T, 'nope')).toEqual([]);
  });
  it('cover chips name the claim, unverified ones score 0, missing ones say so', () => {
    const it0 = T.rows[0].match.items;
    expect(cover(it0[0].covers[0])).toBe('<span class="tw-c" data-tier="proven">TypeScript ← project:lab:language · proven 1</span>');
    expect(cover(it0[1].covers[0])).toBe('<span class="tw-c" data-tier="missing">PostgreSQL · missing</span>');
    expect(cover(it0[2].covers[0])).toBe('<span class="tw-c" data-tier="check">Rust ← skill:rust:declared · check, scores 0</span>');
  });
  it('detail explains every requirement, missing items, pending and reasons', () => {
    const d = detail(T.rows[0], true);
    expect(d).toContain('<h2>Senior Product Engineer <small>Synthwave · Stockholm</small></h2><p class="tw-sm">skill match 44% · score 79</p>');
    expect(d).toContain('<p class="tw-miss">Missing: PostgreSQL</p>');
    expect(d).toContain('<li data-status="covered"><span class="tw-k">required</span><span class="tw-t">5+ years &#60;TypeScript&#62;</span><span class="tw-s">covered</span>');
    expect(d).toContain('<span class="tw-c" data-tier="proven">5+ years · met</span>');
    expect(d).toContain('<span class="tw-c" data-tier="missing">3+ years · short</span>');
    expect(d).toContain('<ul class="tw-why"><li>+25 fullstack/product/frontend title</li><li>+10 region SE (geo mix SE40/EU20/US40)</li></ul>');
    expect(d).not.toContain('Pending');
    expect(detail(T.rows[0], false)).not.toContain('tw-why');
    const d2 = detail(T.rows[1], false);
    expect(d2).toContain('Nothing required is missing.');
    expect(d2).toContain('<p class="tw-pend">Pending: posted date unknown</p>');
    expect(d2).toContain('No requirement list found in this posting.');
    expect(d2).toContain('skill match 100%');
    expect(detail({ ...T.rows[1], pending: ['a', 'b'] }, false)).toContain('Pending: a; b');
    expect(detail({ ...T.rows[0], match: { ...T.rows[0].match, missing: ['A', 'B'] } }, false)).toContain('Missing: A, B</p>');
  });
  it('renders the list with header, mode, cursor and optional detail', () => {
    const h = render(T, startUi());
    expect(h).toContain('<p class="tw-head">2 shown of 4 that passed filters (8 open) · SE 1 · EU 1 · as of 2026-10-23</p>');
    expect(h).toContain('<p class="tw-mode">NORMAL · j/k move · Enter open · w why · o open posting · / search · R refresh</p>');
    expect(h).toContain('<li aria-current="true"><b class="tw-score">79</b><span class="tw-title">Senior Product Engineer</span><span class="tw-co">Synthwave · Stockholm</span><span class="tw-meta">SE · 3d · match 44% · missing 1</span></li>');
    expect(h).toContain('<li><b class="tw-score">78</b><span class="tw-title">Full-Stack Engineer, Agents</span><span class="tw-co">Orbitkit · Berlin</span><span class="tw-meta">EU · date ? · match 100%</span></li>');
    expect(h).not.toContain('tw-detail');
    expect(render(T, { ...startUi(), open: true, cursor: 1 })).toContain('<h2>Full-Stack Engineer, Agents');
    expect(render(T, { ...startUi(), open: true, cursor: 9 })).toContain('<h2>Full-Stack Engineer, Agents');
    expect(render(T, { ...startUi(), query: 'orbit' })).toContain(' · filter “orbit”</p>');
    expect(render(T, { ...startUi(), mode: 'search', query: 'a<' })).toContain('<p class="tw-mode" data-mode="search">/a&#60;▏ · Enter keeps the filter, Esc clears it</p>');
    expect(render(T, { ...startUi(), query: 'zzz' })).toContain('<p class="tw-empty">No postings match.</p>');
    expect(render({ ...T, as_of: '<x>' }, startUi())).toContain('as of &#60;x&#62;');
  });
});
