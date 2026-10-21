// One screen model for the loop (KSP-55 round). Pure: (events, actions) -> what to paint and the one next tap.
// Reads selectView and the ranked rows only. No scoring, ranking or thresholds.
import type { CoreEvent } from './contract';
import type { UserAction, ActionName } from './actions';
import { characterOf } from './character';
import { selectView, rankedRows, rowMarks, rowWhy, layerText, STATIONS, COPY } from './view';

export const TAPS: Record<string, { label: string; action: ActionName }> = {
  ranked: { label: 'Choose this job', action: 'choose' },
  answerWaits: { label: 'Approve answer', action: 'approve_answer' },
  fieldWaits: { label: 'Show me the field', action: 'show_field' },
  confirmWaits: { label: 'I submitted it', action: 'confirm_submitted' },
};

export const LANE_TAG = { det: 'rule', s1: 'quick', s2: 'SI', you: 'you' } as const;

export function screen(events: CoreEvent[], actions: UserAction[]) {
  const v = selectView(events, actions);
  const raw = events.filter((e) => Array.isArray(e.data.ranked)).at(-1)?.data.ranked ?? [];
  const rows = rankedRows(events).map((r, i) => ({
    ...r, marks: rowMarks(raw[i]), why: rowWhy(raw[i]),
    text: { preference: layerText(r.preference), general: layerText(r.general), combined: layerText(r.combined) },
  }));
  const at = STATIONS.indexOf(v.station);
  return {
    state: v.state, station: v.station, character: characterOf(v.state), wait: v.wait, decider: LANE_TAG[v.decider],
    next: TAPS[v.state] ?? null,
    stations: STATIONS.map((s, i) => ({ name: s, lanes: v.who[s].map((l) => LANE_TAG[l]), status: i < at ? 'done' : i === at ? 'now' : 'later' })),
    rows,
    // Submit is only ever pressed by the person: the confirm station never carries an SI tag.
    submitBy: 'you' as const,
    lanesCopy: COPY.lanes,
  };
}

export type Screen = ReturnType<typeof screen>;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

// Static HTML for the screen. The prototype page and the golden test both use it.
export function render(s: Screen): string {
  const steps = s.stations.map((st) =>
    `<li class="st st-${st.status}" data-station="${st.name}"><span class="st-name">${st.name}</span>${st.lanes.map((l) => `<b class="tag tag-${l}">${l}</b>`).join('')}</li>`).join('');
  const rows = s.rows.map((r) =>
    `<article class="card" data-id="${esc(r.id)}"><h3>${esc(r.firm)} <small>${esc(r.role)}</small></h3>` +
    `<dl class="scores"><div><dt>Preference</dt><dd>${r.text.preference}</dd></div><div><dt>General</dt><dd>${r.text.general}</dd></div><div class="combined"><dt>Combined</dt><dd>${r.text.combined}</dd></div></dl>` +
    (r.marks.length ? `<p class="marks">${r.marks.map((m) => `<span class="mark mark-${m}">${m}</span>`).join('')}</p>` : '') +
    `<details class="why"${s.station === 'why' ? ' open' : ''}><summary>Why?</summary>${(['preference', 'general', 'combined'] as const).map((k) =>
      `<p><b>${k}</b> used: ${r.why[k].used.map(esc).join(', ') || 'none'}${k === 'combined' ? '' : `; unknown: ${r.why[k].unknown.map(esc).join(', ') || 'none'}`}</p>`).join('')}</details></article>`).join('');
  const next = s.next ? `<button class="next" data-action="${s.next.action}">${s.next.label}</button>` : '';
  return `<header class="now"><p class="who tag tag-${s.decider}">${s.decider}</p><h2>${s.wait ?? s.station}</h2>${next}</header>` +
    `<ol class="stations">${steps}</ol><section class="rows">${rows}</section>`;
}
