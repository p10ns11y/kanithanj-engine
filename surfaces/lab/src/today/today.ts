// Today / Queue / Profile as a thin client of the core's CCM layer. The browser only turns key presses into CCM
// tokens and draws the screen the core returns (`keys` / `view`): no cursor, mode, search or undo logic lives here.
export type CoverState = 'confirmed' | 'unconfirmed' | 'not_found';
export type Cover = { skill: string; claim: string | null; tier: string; points: number; unverified: string | null; state?: CoverState; alternative?: boolean };
export type Item = { text: string; class: string; covers: Cover[]; years: number | null; years_ok: boolean | null; status: string; points: number };
export type Match = { items: Item[]; skill_match: number; missing: string[]; unconfirmed?: { skill: string; claim: string }[] };
export type Row = { id: number; url: string; company: string; title: string; location: string; region: string; age_days: number | null; score: number; reasons: string[]; pending: string[]; match: Match };
export type Claim = { id: string; predicate: string; value: string; status: string; tier: string | null; evidence: { source: string; locator: string; quote: string }[] };
export type View = { screen: 'today' | 'queue' | 'profile'; cursor: number; mode: 'normal' | 'search' | 'cmdline'; pending: string; query: string; open: boolean; why: boolean; message: string | null; readback?: { prompt: string; source: string } | null };
export type Meta = { as_of: string; considered: number; passed_filters: number; shown: number; by_region: Record<string, number> };
export type ScreenItem = { kind: 'posting' | 'claim'; id: string; label: string; status: string | null; url: string | null; row: Row | Claim };
export type Screen = { view: View; meta: Meta | null; count: number; items: ScreenItem[]; detail: Row | Claim | null; voice?: { mic: 'muted' | 'ptt' | 'listening'; note: string | null } };

const NAMED: Record<string, string> = {
  Enter: '<Enter>', Escape: '<Esc>', Backspace: '<BS>', ArrowDown: '<Down>', ArrowUp: '<Up>', Tab: '<Tab>', ' ': '<Space>', '<': '<lt>',
};
// A browser key press -> one CCM token, or null for keys the core never sees (modifiers, function keys).
export function token(k: { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }): string | null {
  if (k.metaKey || k.altKey) return null;
  if (k.ctrlKey) return k.key.length === 1 ? `<C-${k.key.toLowerCase()}>` : null;
  if (NAMED[k.key]) return NAMED[k.key];
  return k.key.length === 1 ? k.key : null;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const pct = (x: number) => `${Math.round(x * 100)}%`;

// Three requirement states, as the core sends them: confirmed (scores), found but unconfirmed (needs your yes,
// scores 0), not found (the only one called missing). Older payloads without `state` read the same way.
export function cover(c: Cover): string {
  const st = c.state ?? (c.claim ? 'confirmed' : c.unverified ? 'unconfirmed' : 'not_found');
  if (st === 'confirmed') return `<span class="tw-c" data-state="confirmed" data-tier="${c.tier}">${esc(c.skill)} ← ${esc(c.claim ?? '')} · ${c.tier} ${c.points}</span>`;
  if (st === 'unconfirmed') return `<span class="tw-c" data-state="unconfirmed" data-tier="check">${esc(c.skill)} ← ${esc(c.unverified ?? '')} · needs your yes · scores 0</span>`;
  if (c.alternative) return `<span class="tw-c" data-state="not_found" data-tier="alternative">${esc(c.skill)} · not found · an alternative is</span>`;
  return `<span class="tw-c" data-state="not_found" data-tier="missing">${esc(c.skill)} · missing</span>`;
}

const STATUS: Record<string, string> = { needs_yes: 'needs your yes' };

export function detail(r: Row, why: boolean): string {
  const items = r.match.items.map((i) => {
    const yrs = i.years === null ? '' : `<span class="tw-c" data-tier="${i.years_ok ? 'proven' : 'missing'}">${i.years}+ years · ${i.years_ok ? 'met' : 'short'}</span>`;
    return `<li data-status="${i.status}"><span class="tw-k">${i.class}</span><span class="tw-t">${esc(i.text)}</span><span class="tw-s">${STATUS[i.status] ?? i.status}</span><div>${i.covers.map(cover).join('')}${yrs}</div></li>`;
  }).join('');
  const missing = r.match.missing.length ? `<p class="tw-miss">Missing: ${r.match.missing.map(esc).join(', ')}</p>` : '<p class="tw-miss">Nothing required is missing.</p>';
  const un = r.match.unconfirmed ?? [];
  const yes = un.length ? `<p class="tw-yes">Needs your yes: ${un.map((u) => esc(u.skill)).join(', ')} · y confirms ${esc(un[0].skill)} (${esc(un[0].claim)})</p>` : '';
  const pend = r.pending.length ? `<p class="tw-pend">Pending: ${r.pending.map(esc).join('; ')}</p>` : '';
  const reasons = why ? `<ul class="tw-why">${r.reasons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
  return `<section class="tw-detail"><h2>${esc(r.title)} <small>${esc(r.company)} · ${esc(r.location)}</small></h2><p class="tw-sm">skill match ${pct(r.match.skill_match)} · score ${r.score}</p>${missing}${yes}${pend}${reasons}<ol class="tw-items">${items || '<li>No requirement list found in this posting.</li>'}</ol></section>`;
}

export function claimDetail(c: Claim): string {
  const ev = c.evidence.map((e) => `<li><span class="tw-k">${esc(e.source)}</span>${esc(e.locator)}: “${esc(e.quote)}”</li>`).join('');
  return `<section class="tw-detail"><h2>${esc(c.value)} <small>${esc(c.id)}</small></h2><p class="tw-sm">${esc(c.status)}${c.tier ? ` · ${esc(c.tier)}` : ''}</p><ol class="tw-items">${ev || '<li>No evidence.</li>'}</ol></section>`;
}

const TITLES = { today: 'Today', queue: 'Queue', profile: 'Profile' };
const HINTS = {
  today: 'j/k move · Enter open · y yes to a found skill · w why · o open posting · / search · R refresh · gq queue · gp profile · u undo · ? help',
  queue: 'j/k move · y verify · n reject (final) · e fix · Enter open · . repeat · u undo · Ctrl-r redo · gt today',
  profile: 'j/k move · o reopen · y verify · e fix · Enter open · u undo · Ctrl-r redo · gt today',
};

function modeLine(v: View): string {
  if (v.mode === 'search') return `<p class="tw-mode" data-mode="search">/${esc(v.pending)}▏ · Enter keeps the filter, Esc clears it</p>`;
  if (v.mode === 'cmdline') return `<p class="tw-mode" data-mode="cmdline">:${esc(v.pending)}▏ · Enter runs, Esc cancels</p>`;
  const pending = v.pending ? ` · ${esc(v.pending)}…` : '';
  return `<p class="tw-mode">NORMAL${pending} · ${HINTS[v.screen]}${v.query ? ` · filter “${esc(v.query)}”` : ''}</p>`;
}

const MIC = { muted: 'mic closed · :listen or :ptt to open', ptt: 'push to talk · hold the mic button', listening: 'listening · say “stop listening” or :mute' };
// Mic state from the core. Muted means the mic is closed: the glue holds no audio stream at all.
export function mic(s: Screen): string {
  const m = s.voice?.mic ?? 'muted';
  return `<p class="tw-mic" data-mic="${m}">${m === 'muted' ? '○' : '●'} ${MIC[m]}${s.voice?.note ? ` · ${esc(s.voice.note)}` : ''}</p>`;
}

function head(s: Screen): string {
  const m = s.meta;
  if (s.view.screen === 'today' && m) {
    const regions = Object.entries(m.by_region).map(([k, v]) => `${k} ${v}`).join(' · ');
    return `<p class="tw-head">${m.shown} shown of ${m.passed_filters} that passed filters (${m.considered} open) · ${esc(regions)} · as of ${esc(m.as_of)}</p>`;
  }
  return `<p class="tw-head">${TITLES[s.view.screen]} · ${s.count} ${s.view.screen === 'queue' ? 'to check' : 'claims'}</p>`;
}

function line(it: ScreenItem, current: boolean): string {
  const cur = current ? ' aria-current="true"' : '';
  if (it.kind === 'posting') {
    const r = it.row as Row;
    return `<li${cur}><b class="tw-score">${r.score}</b><span class="tw-title">${esc(r.title)}</span><span class="tw-co">${esc(r.company)} · ${esc(r.location)}</span><span class="tw-meta">${r.region} · ${r.age_days === null ? 'date ?' : `${r.age_days}d`} · match ${pct(r.match.skill_match)}${r.match.missing.length ? ` · missing ${r.match.missing.length}` : ''}${r.match.unconfirmed?.length ? ` · ${r.match.unconfirmed.length} need your yes` : ''}</span></li>`;
  }
  const c = it.row as Claim;
  return `<li${cur} data-status="${esc(c.status)}"><b class="tw-score">${esc(c.status)}</b><span class="tw-title">${esc(c.value)}</span><span class="tw-co">${esc(c.id)}</span><span class="tw-meta">${c.tier ? esc(c.tier) : c.predicate}</span></li>`;
}

// The whole screen, from the core's payload.
export function render(s: Screen): string {
  const v = s.view;
  const rb = v.readback ? `<p class="tw-readback" role="alert">${esc(v.readback.prompt)}</p>` : '';
  const msg = v.message && !v.readback ? `<p class="tw-msg">${esc(v.message)}</p>` : '';
  const top = `${head(s)}${mic(s)}${modeLine(v)}${rb}${msg}`;
  if (!s.items.length) return `${top}<p class="tw-empty">${v.screen === 'today' ? 'No postings match.' : 'Nothing here.'}</p>`;
  const list = s.items.map((it, i) => line(it, i === v.cursor)).join('');
  const d = s.detail ? ('match' in s.detail ? detail(s.detail as Row, v.why) : claimDetail(s.detail as Claim)) : '';
  return `${top}<div class="tw-grid"><ol class="tw-list">${list}</ol>${d}</div>`;
}
