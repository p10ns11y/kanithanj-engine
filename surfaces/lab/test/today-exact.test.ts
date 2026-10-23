import { describe, it, expect } from 'vitest';
import { render, detail, startUi, type Row, type Today } from '../src/today/today';

// Exact HTML for a minimal synthetic Today, so separators and empty branches are pinned.
const r = (id: number, extra: Partial<Row> = {}): Row => ({
  id, url: `https://jobs.example/${id}`, company: `Co${id}`, title: `T${id}`, location: 'Stockholm', region: 'SE', age_days: 2, score: 50,
  reasons: ['+1 a', '+2 b'], pending: [],
  match: { skill_match: 0.5, missing: [], items: [
    { text: 'Go or Rust', class: 'required', years: null, years_ok: null, status: 'partial', points: 0.5,
      covers: [{ skill: 'Go', claim: null, tier: 'missing', points: 0, unverified: null }, { skill: 'Rust', claim: null, tier: 'missing', points: 0, unverified: null }] },
    { text: 'SQL', class: 'nice', years: null, years_ok: null, status: 'missing', points: 0, covers: [] }] },
  ...extra,
});
const T: Today = { as_of: '2026-10-23', considered: 2, passed_filters: 2, shown: 2, by_region: { SE: 2 }, rows: [r(1), r(2)] };

describe('today exact html', () => {
  it('detail without years, pending or reasons', () => {
    expect(detail(r(1), false)).toBe(
      '<section class="tw-detail"><h2>T1 <small>Co1 · Stockholm</small></h2><p class="tw-sm">skill match 50% · score 50</p><p class="tw-miss">Nothing required is missing.</p>'
      + '<ol class="tw-items"><li data-status="partial"><span class="tw-k">required</span><span class="tw-t">Go or Rust</span><span class="tw-s">partial</span><div><span class="tw-c" data-tier="missing">Go · missing</span><span class="tw-c" data-tier="missing">Rust · missing</span></div></li>'
      + '<li data-status="missing"><span class="tw-k">nice</span><span class="tw-t">SQL</span><span class="tw-s">missing</span><div></div></li></ol></section>');
  });
  it('list without detail', () => {
    const li = (n: number, cur: boolean) => `<li${cur ? ' aria-current="true"' : ''}><b class="tw-score">50</b><span class="tw-title">T${n}</span><span class="tw-co">Co${n} · Stockholm</span><span class="tw-meta">SE · 2d · match 50%</span></li>`;
    expect(render(T, startUi())).toBe(
      '<p class="tw-head">2 shown of 2 that passed filters (2 open) · SE 2 · as of 2026-10-23</p>'
      + '<p class="tw-mode">NORMAL · j/k move · Enter open · w why · o open posting · / search · R refresh</p>'
      + `<div class="tw-grid"><ol class="tw-list">${li(1, true)}${li(2, false)}</ol></div>`);
  });
});
