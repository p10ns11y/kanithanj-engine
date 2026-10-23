// Thin Today/Queue/Profile client: key tokens out, screen in (synthetic data only).
import { describe, it, expect } from 'vitest';
import { token, render, mic, detail, claimDetail, cover, type Row, type Claim, type Screen, type View } from '../src/today/today';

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
const R1 = row(1, 'Senior Product Engineer', 'Synthwave', 'SE');
const R2 = row(2, 'Full-Stack Engineer, Agents', 'Orbitkit', 'EU', { age_days: null, pending: ['posted date unknown'], match: { skill_match: 1, missing: [], items: [] } });
const V: View = { screen: 'today', cursor: 0, mode: 'normal', pending: '', query: '', open: false, why: false, message: null };
const meta = { as_of: '2026-10-23', considered: 8, passed_filters: 4, shown: 2, by_region: { SE: 1, EU: 1 } };
const items = [R1, R2].map((r) => ({ kind: 'posting' as const, id: String(r.id), label: r.title, status: null, url: r.url, row: r }));
const S = (v: Partial<View> = {}, extra: Partial<Screen> = {}): Screen => ({ view: { ...V, ...v }, meta, count: 2, items, detail: null, ...extra });
const C: Claim = { id: 'skill:rust:declared', predicate: 'declared', value: 'Rust', status: 'check', tier: 'declared', evidence: [{ source: 'linkedin:x', locator: 'Skills.csv row 3', quote: 'Rust' }] };

describe('key tokens', () => {
  it('maps browser keys to CCM tokens and drops the rest', () => {
    expect(token({ key: 'j' })).toBe('j');
    expect(token({ key: 'G' })).toBe('G');
    expect(token({ key: 'Enter' })).toBe('<Enter>');
    expect(token({ key: 'Escape' })).toBe('<Esc>');
    expect(token({ key: 'Backspace' })).toBe('<BS>');
    expect(token({ key: 'ArrowDown' })).toBe('<Down>');
    expect(token({ key: 'ArrowUp' })).toBe('<Up>');
    expect(token({ key: 'Tab' })).toBe('<Tab>');
    expect(token({ key: ' ' })).toBe('<Space>');
    expect(token({ key: '<' })).toBe('<lt>');
    expect(token({ key: 'r', ctrlKey: true })).toBe('<C-r>');
    expect(token({ key: 'R', ctrlKey: true })).toBe('<C-r>');
    expect(token({ key: 'Enter', ctrlKey: true })).toBeNull();
    expect(token({ key: 'r', metaKey: true })).toBeNull();
    expect(token({ key: 'r', altKey: true })).toBeNull();
    expect(token({ key: 'Shift' })).toBeNull();
    expect(token({ key: 'F5' })).toBeNull();
  });
});

describe('screen', () => {
  it('cover chips name the claim, unverified ones score 0, missing ones say so', () => {
    const it0 = R1.match.items;
    expect(cover(it0[0].covers[0])).toBe('<span class="tw-c" data-state="confirmed" data-tier="proven">TypeScript ← project:lab:language · proven 1</span>');
    expect(cover(it0[1].covers[0])).toBe('<span class="tw-c" data-state="not_found" data-tier="missing">PostgreSQL · missing</span>');
    expect(cover(it0[2].covers[0])).toBe('<span class="tw-c" data-state="unconfirmed" data-tier="check">Rust ← skill:rust:declared · needs your yes · scores 0</span>');
  });
  it('three states: core state wins; confirmed scores, unconfirmed needs your yes, only not_found is missing', () => {
    const c = { skill: 'Vue', claim: null, tier: 'missing', points: 0, unverified: null };
    expect(cover({ ...c, state: 'not_found' })).toBe('<span class="tw-c" data-state="not_found" data-tier="missing">Vue · missing</span>');
    expect(cover({ ...c, unverified: 'project:x:uses:vue', state: 'unconfirmed' })).toBe('<span class="tw-c" data-state="unconfirmed" data-tier="check">Vue ← project:x:uses:vue · needs your yes · scores 0</span>');
    expect(cover({ ...c, claim: 'project:x:uses:vue', tier: 'proven', points: 1, state: 'confirmed' })).toBe('<span class="tw-c" data-state="confirmed" data-tier="proven">Vue ← project:x:uses:vue · proven 1</span>');
    expect(cover({ ...c, claim: 'k', unverified: 'u', state: 'not_found' })).toContain('Vue · missing');
    expect(cover({ ...c, state: 'not_found', alternative: true })).toBe('<span class="tw-c" data-state="not_found" data-tier="alternative">Vue · not found · an alternative is</span>');
    expect(cover({ ...c, state: 'not_found', alternative: false })).toContain('Vue · missing');
    const items = [{ text: 'TS', class: 'required', years: null, years_ok: null, status: 'needs_yes', points: 0, covers: [{ ...c, skill: 'TypeScript', unverified: 'project:a:language', state: 'unconfirmed' as const }] }];
    const r = { ...R1, match: { skill_match: 0, missing: ['Node.js'], unconfirmed: [{ skill: 'TypeScript', claim: 'project:a:language' }, { skill: 'JavaScript', claim: 'project:b:language' }], items } };
    const d = detail(r, false);
    expect(d).toContain('<p class="tw-miss">Missing: Node.js</p><p class="tw-yes">Needs your yes: TypeScript, JavaScript · y confirms TypeScript (project:a:language)</p>');
    expect(d).toContain('<li data-status="needs_yes"><span class="tw-k">required</span><span class="tw-t">TS</span><span class="tw-s">needs your yes</span>');
    expect(d).not.toContain('Missing: TypeScript');
    expect(detail({ ...r, match: { ...r.match, unconfirmed: [] } }, false)).not.toContain('tw-yes');
    expect(detail({ ...r, match: { ...r.match, unconfirmed: undefined } }, false)).not.toContain('tw-yes');
    const s = render({ ...S(), items: [{ kind: 'posting', id: '1', label: 'x', status: null, url: null, row: r }] });
    expect(s).toContain('match 0% · missing 1 · 2 need your yes</span>');
    expect(render({ ...S(), items: [{ kind: 'posting', id: '1', label: 'x', status: null, url: null, row: { ...r, match: { ...r.match, unconfirmed: [] } } }] })).not.toContain('need your yes</span>');
  });
  it('posting detail explains every requirement, missing items, pending and reasons', () => {
    expect(detail(R1, true)).toBe('<section class="tw-detail"><h2>Senior Product Engineer <small>Synthwave · Stockholm</small></h2><p class="tw-sm">skill match 44% · score 79</p><p class="tw-miss">Missing: PostgreSQL</p><ul class="tw-why"><li>+25 fullstack/product/frontend title</li><li>+10 region SE (geo mix SE40/EU20/US40)</li></ul><ol class="tw-items"><li data-status="covered"><span class="tw-k">required</span><span class="tw-t">5+ years &#60;TypeScript&#62;</span><span class="tw-s">covered</span><div><span class="tw-c" data-state="confirmed" data-tier="proven">TypeScript ← project:lab:language · proven 1</span><span class="tw-c" data-tier="proven">5+ years · met</span></div></li><li data-status="missing"><span class="tw-k">required</span><span class="tw-t">PostgreSQL</span><span class="tw-s">missing</span><div><span class="tw-c" data-state="not_found" data-tier="missing">PostgreSQL · missing</span></div></li><li data-status="missing"><span class="tw-k">nice</span><span class="tw-t">Rust</span><span class="tw-s">missing</span><div><span class="tw-c" data-state="unconfirmed" data-tier="check">Rust ← skill:rust:declared · needs your yes · scores 0</span><span class="tw-c" data-tier="missing">3+ years · short</span></div></li></ol></section>');
    expect(detail(R2, false)).toBe('<section class="tw-detail"><h2>Full-Stack Engineer, Agents <small>Orbitkit · Berlin</small></h2><p class="tw-sm">skill match 100% · score 78</p><p class="tw-miss">Nothing required is missing.</p><p class="tw-pend">Pending: posted date unknown</p><ol class="tw-items"><li>No requirement list found in this posting.</li></ol></section>');
    expect(detail({ ...R2, pending: ['a', 'b'] }, false)).toContain('Pending: a; b');
    expect(detail({ ...R1, match: { ...R1.match, missing: ['A', 'B'] } }, false)).toContain('Missing: A, B</p>');
  });
  it('claim detail shows status, tier and evidence', () => {
    expect(claimDetail(C)).toBe('<section class="tw-detail"><h2>Rust <small>skill:rust:declared</small></h2><p class="tw-sm">check · declared</p><ol class="tw-items"><li><span class="tw-k">linkedin:x</span>Skills.csv row 3: “Rust”</li></ol></section>');
    expect(claimDetail({ ...C, tier: null, evidence: [] })).toBe('<section class="tw-detail"><h2>Rust <small>skill:rust:declared</small></h2><p class="tw-sm">check</p><ol class="tw-items"><li>No evidence.</li></ol></section>');
  });
  it('today list: header, mode line, cursor, detail from the core', () => {
    expect(render(S())).toBe('<p class="tw-head">2 shown of 4 that passed filters (8 open) · SE 1 · EU 1 · as of 2026-10-23</p><p class="tw-mic" data-mic="muted">○ mic closed · :listen or :ptt to open</p><p class="tw-mode">NORMAL · j/k move · Enter open · y yes to a found skill · w why · o open posting · / search · R refresh · gq queue · gp profile · u undo · ? help</p><div class="tw-grid"><ol class="tw-list"><li aria-current="true"><b class="tw-score">79</b><span class="tw-title">Senior Product Engineer</span><span class="tw-co">Synthwave · Stockholm</span><span class="tw-meta">SE · 3d · match 44% · missing 1</span></li><li><b class="tw-score">78</b><span class="tw-title">Full-Stack Engineer, Agents</span><span class="tw-co">Orbitkit · Berlin</span><span class="tw-meta">EU · date ? · match 100%</span></li></ol></div>');
    expect(render(S({ cursor: 1, open: true }, { detail: R2 }))).toContain('<li aria-current="true"><b class="tw-score">78</b>');
    expect(render(S({ open: true }, { detail: R2 }))).toContain('</ol><section class="tw-detail"><h2>Full-Stack Engineer, Agents');
    expect(render(S({ why: true }, { detail: R1 }))).toContain('<ul class="tw-why">');
    expect(render(S({ query: 'orbit' }))).toContain(' · ? help · filter “orbit”</p>');
    expect(render(S({ pending: '5g' }))).toContain('<p class="tw-mode">NORMAL · 5g… · j/k');
    expect(render(S({ mode: 'search', pending: 'a<' }))).toContain('<p class="tw-mode" data-mode="search">/a&#60;▏ · Enter keeps the filter, Esc clears it</p>');
    expect(render(S({ mode: 'cmdline', pending: 'verify x' }))).toContain('<p class="tw-mode" data-mode="cmdline">:verify x▏ · Enter runs, Esc cancels</p>');
    expect(render(S({ message: 'counts work <only> on moves' }))).toContain('</p><p class="tw-msg">counts work &#60;only&#62; on moves</p><div');
    expect(render(S({}, { items: [], count: 0 }))).toBe('<p class="tw-head">2 shown of 4 that passed filters (8 open) · SE 1 · EU 1 · as of 2026-10-23</p><p class="tw-mic" data-mic="muted">○ mic closed · :listen or :ptt to open</p><p class="tw-mode">NORMAL · j/k move · Enter open · y yes to a found skill · w why · o open posting · / search · R refresh · gq queue · gp profile · u undo · ? help</p><p class="tw-empty">No postings match.</p>');
    expect(render(S({}, { meta: { ...meta, as_of: '<x>' } }))).toContain('as of &#60;x&#62;');
    expect(render(S({}, { meta: null }))).toContain('<p class="tw-head">Today · 2 claims</p>');
  });
  it('queue and profile lists show claims', () => {
    const q: Screen = { view: { ...V, screen: 'queue' }, meta: null, count: 1, items: [{ kind: 'claim', id: C.id, label: C.id, status: 'check', url: null, row: C }], detail: null };
    expect(render(q)).toBe('<p class="tw-head">Queue · 1 to check</p><p class="tw-mic" data-mic="muted">○ mic closed · :listen or :ptt to open</p><p class="tw-mode">NORMAL · j/k move · y verify · n reject (final) · e fix · Enter open · . repeat · u undo · Ctrl-r redo · gt today</p><div class="tw-grid"><ol class="tw-list"><li aria-current="true" data-status="check"><b class="tw-score">check</b><span class="tw-title">Rust</span><span class="tw-co">skill:rust:declared</span><span class="tw-meta">declared</span></li></ol></div>');
    const p: Screen = { ...q, view: { ...q.view, screen: 'profile', open: true }, items: [{ ...q.items[0], row: { ...C, tier: null } }], detail: C };
    const h = render(p);
    expect(h).toContain('<p class="tw-head">Profile · 1 claims</p><p class="tw-mic" data-mic="muted">○ mic closed · :listen or :ptt to open</p><p class="tw-mode">NORMAL · j/k move · o reopen · y verify · e fix · Enter open · u undo · Ctrl-r redo · gt today</p>');
    expect(h).toContain('<span class="tw-meta">declared</span>');
    expect(h).toContain('<section class="tw-detail"><h2>Rust');
    expect(render({ ...q, items: [], count: 0 })).toContain('<p class="tw-empty">Nothing here.</p>');
  });
  it('voice: mic state, readback instead of the message, action strip', () => {
    const q: Screen = { view: { ...V, screen: 'queue' }, meta: null, count: 1, items: [{ kind: 'claim', id: C.id, label: C.id, status: 'check', url: null, row: C }], detail: null };
    expect(mic(q)).toBe('<p class="tw-mic" data-mic="muted">○ mic closed · :listen or :ptt to open</p>');
    expect(mic({ ...q, voice: { mic: 'listening', note: null } })).toBe('<p class="tw-mic" data-mic="listening">● listening · say “stop listening” or :mute</p>');
    expect(mic({ ...q, voice: { mic: 'ptt', note: null } })).toBe('<p class="tw-mic" data-mic="ptt">● push to talk · hold the mic button</p>');
    expect(mic({ ...q, voice: { mic: 'muted', note: 'after <crash>' } })).toBe('<p class="tw-mic" data-mic="muted">○ mic closed · :listen or :ptt to open · after &#60;crash&#62;</p>');
    const rb = render({ ...q, view: { ...q.view, message: 'hidden', readback: { prompt: 'Reject <x>? · y or Enter: yes', source: 'keys' } } });
    expect(rb).toContain('<p class="tw-readback" role="alert">Reject &#60;x&#62;? · y or Enter: yes</p>');
    expect(rb).not.toContain('hidden');
    const strip = render({ ...q, view: { ...q.view, message: '✓ next  ·  ✗ submit it: nothing is ever submitted by voice', readback: null } });
    expect(strip).toContain('<p class="tw-msg">✓ next  ·  ✗ submit it: nothing is ever submitted by voice</p>');
    expect(strip).not.toContain('tw-readback');
  });
});
