// Today screen logic (session 4). Pure: the core ranks and persists the list; this moves through it with Vim keys,
// renders each match with the claim that covers every requirement, and never submits anything (`o` opens the posting).
export type Cover = { skill: string; claim: string | null; tier: string; points: number; unverified: string | null };
export type Item = { text: string; class: string; covers: Cover[]; years: number | null; years_ok: boolean | null; status: string; points: number };
export type Match = { items: Item[]; skill_match: number; missing: string[] };
export type Row = { id: number; url: string; company: string; title: string; location: string; region: string; age_days: number | null; score: number; reasons: string[]; pending: string[]; match: Match };
export type Today = { as_of: string; considered: number; passed_filters: number; shown: number; by_region: Record<string, number>; rows: Row[] };
export type Ui = { cursor: number; open: boolean; why: boolean; mode: 'normal' | 'search'; query: string; pending: string };
export type Effect = { open: string } | { refresh: true };
export type Step = { ui: Ui; effect?: Effect };

export const startUi = (): Ui => ({ cursor: 0, open: false, why: false, mode: 'normal', query: '', pending: '' });

export function visible(t: Today, q: string): Row[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return t.rows.filter((r) => words.every((w) => `${r.company} ${r.title} ${r.location} ${r.region}`.toLowerCase().includes(w)));
}

export function key(ui: Ui, k: string, size: number, focused?: Row): Step {
  if (ui.mode === 'search') {
    if (k === 'Enter') return { ui: { ...ui, mode: 'normal', cursor: 0 } };
    if (k === 'Escape') return { ui: { ...ui, mode: 'normal', query: '', cursor: 0 } };
    if (k === 'Backspace') return { ui: { ...ui, query: ui.query.slice(0, -1) } };
    return k.length === 1 ? { ui: { ...ui, query: ui.query + k } } : { ui };
  }
  const last = Math.max(0, size - 1);
  const at = (c: number) => ({ ...ui, cursor: Math.min(last, Math.max(0, c)), pending: '' });
  if (ui.pending === 'g') return { ui: k === 'g' ? at(0) : { ...ui, pending: '' } };
  switch (k) {
    case 'j': case 'ArrowDown': return { ui: at(ui.cursor + 1) };
    case 'k': case 'ArrowUp': return { ui: at(ui.cursor - 1) };
    case 'G': return { ui: at(last) };
    case 'g': return { ui: { ...ui, pending: 'g' } };
    case '/': return { ui: { ...ui, mode: 'search', query: '' } };
    case 'Escape': case 'h': return { ui: { ...ui, open: false, why: false } };
    case 'R': return { ui, effect: { refresh: true } };
  }
  if (!focused) return { ui };
  switch (k) {
    case 'Enter': case 'l': return { ui: { ...ui, open: true } };
    case 'w': return { ui: { ...ui, open: true, why: !ui.why } };
    case 'o': return { ui, effect: { open: focused.url } };
  }
  return { ui };
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const pct = (x: number) => `${Math.round(x * 100)}%`;

export function cover(c: Cover): string {
  if (c.claim) return `<span class="tw-c" data-tier="${c.tier}">${esc(c.skill)} ← ${esc(c.claim)} · ${c.tier} ${c.points}</span>`;
  if (c.unverified) return `<span class="tw-c" data-tier="check">${esc(c.skill)} ← ${esc(c.unverified)} · check, scores 0</span>`;
  return `<span class="tw-c" data-tier="missing">${esc(c.skill)} · missing</span>`;
}

export function detail(r: Row, why: boolean): string {
  const items = r.match.items.map((i) => {
    const yrs = i.years === null ? '' : `<span class="tw-c" data-tier="${i.years_ok ? 'proven' : 'missing'}">${i.years}+ years · ${i.years_ok ? 'met' : 'short'}</span>`;
    return `<li data-status="${i.status}"><span class="tw-k">${i.class}</span><span class="tw-t">${esc(i.text)}</span><span class="tw-s">${i.status}</span><div>${i.covers.map(cover).join('')}${yrs}</div></li>`;
  }).join('');
  const missing = r.match.missing.length ? `<p class="tw-miss">Missing: ${r.match.missing.map(esc).join(', ')}</p>` : '<p class="tw-miss">Nothing required is missing.</p>';
  const pend = r.pending.length ? `<p class="tw-pend">Pending: ${r.pending.map(esc).join('; ')}</p>` : '';
  const reasons = why ? `<ul class="tw-why">${r.reasons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
  return `<section class="tw-detail"><h2>${esc(r.title)} <small>${esc(r.company)} · ${esc(r.location)}</small></h2><p class="tw-sm">skill match ${pct(r.match.skill_match)} · score ${r.score}</p>${missing}${pend}${reasons}<ol class="tw-items">${items || '<li>No requirement list found in this posting.</li>'}</ol></section>`;
}

export function render(t: Today, ui: Ui): string {
  const rows = visible(t, ui.query);
  const regions = Object.entries(t.by_region).map(([k, v]) => `${k} ${v}`).join(' · ');
  const head = `<p class="tw-head">${t.shown} shown of ${t.passed_filters} that passed filters (${t.considered} open) · ${esc(regions)} · as of ${esc(t.as_of)}</p>`;
  const mode = ui.mode === 'search'
    ? `<p class="tw-mode" data-mode="search">/${esc(ui.query)}▏ · Enter keeps the filter, Esc clears it</p>`
    : `<p class="tw-mode">NORMAL · j/k move · Enter open · w why · o open posting · / search · R refresh${ui.query ? ` · filter “${esc(ui.query)}”` : ''}</p>`;
  if (!rows.length) return `${head}${mode}<p class="tw-empty">No postings match.</p>`;
  const list = rows.map((r, i) => `<li${i === ui.cursor ? ' aria-current="true"' : ''}><b class="tw-score">${r.score}</b><span class="tw-title">${esc(r.title)}</span><span class="tw-co">${esc(r.company)} · ${esc(r.location)}</span><span class="tw-meta">${r.region} · ${r.age_days === null ? 'date ?' : `${r.age_days}d`} · match ${pct(r.match.skill_match)}${r.match.missing.length ? ` · missing ${r.match.missing.length}` : ''}</span></li>`).join('');
  const focus = rows[Math.min(ui.cursor, rows.length - 1)];
  return `${head}${mode}<div class="tw-grid"><ol class="tw-list">${list}</ol>${ui.open ? detail(focus, ui.why) : ''}</div>`;
}
