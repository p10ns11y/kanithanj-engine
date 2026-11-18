// Pure selector: (core events, user actions) -> what the lab paints. Same inputs, same output on any seek.
import { createActor } from 'xstate';
import type { CoreEvent } from './contract';
import type { UserAction } from './actions';
import { flow } from './flow';

export const STATIONS = ['find', 'pick', 'why', 'pack', 'apply', 'confirm', 'followup'] as const;
type Station = (typeof STATIONS)[number];
type Lane = 'det' | 's1' | 's2' | 'you';

// User-facing copy. Say SI.
export const COPY = {
  lanes: { det: 'Rules', s1: 'Quick hint (System 1)', s2: 'SI thinking (System 2)', you: 'You' },
  waits: { ranked: 'Choose one job', answerWaits: 'Approve or edit this answer', fieldWaits: 'This field is yours', confirmWaits: 'Only you can submit' },
};

export const STATE_VIEW: Record<string, { station: Station; decider: Lane }> = {
  idle: { station: 'find', decider: 'det' }, finding: { station: 'find', decider: 'det' }, found: { station: 'find', decider: 'det' },
  ranked: { station: 'pick', decider: 'you' }, chosenSent: { station: 'pick', decider: 'you' }, chosen: { station: 'pick', decider: 'you' },
  reasoning: { station: 'why', decider: 's2' }, reasoned: { station: 'why', decider: 's2' },
  packHinted: { station: 'pack', decider: 's1' }, drafting: { station: 'pack', decider: 's2' }, answerWaits: { station: 'pack', decider: 'you' },
  answerSent: { station: 'pack', decider: 'you' }, packed: { station: 'pack', decider: 'det' },
  applying: { station: 'apply', decider: 'det' }, prefilled: { station: 'apply', decider: 's1' }, escalating: { station: 'apply', decider: 's2' },
  resolved: { station: 'apply', decider: 's2' }, writing: { station: 'apply', decider: 's2' }, fieldWaits: { station: 'apply', decider: 'you' },
  focusing: { station: 'apply', decider: 'you' }, focused: { station: 'apply', decider: 'you' },
  confirmWaits: { station: 'confirm', decider: 'you' }, confirmSent: { station: 'confirm', decider: 'you' }, confirmed: { station: 'confirm', decider: 'you' },
  timed: { station: 'followup', decider: 's1' }, followDrafting: { station: 'followup', decider: 's2' }, followReady: { station: 'followup', decider: 's2' },
};

export const eventType = (e: CoreEvent) =>
  `${e.step}.${e.status === 'running' && e.data.phase ? e.data.phase : e.status}${e.escalated_from === 's1' ? '.escalated' : ''}`;

export interface Field { by: 's1' | 'undone' | 'escalated' | 's2esc'; value: string; p?: number }

export function selectView(events: CoreEvent[], actions: UserAction[]) {
  const actor = createActor(flow).start();
  for (const e of events) actor.send({ type: eventType(e) });
  for (const a of actions) actor.send({ type: a.action, field: a.field } as { type: string });
  const snap = actor.getSnapshot(); actor.stop();
  const state = snap.value as string, vw = STATE_VIEW[state];

  const who = Object.fromEntries(STATIONS.map((s) => [s, [] as Lane[]])) as Record<Station, Lane[]>;
  const add = (s: string, k: Lane) => { const l = who[s as Station]; if (l && !l.includes(k)) l.push(k); };
  events.forEach((e) => { if (e.system === 's1' || e.system === 's2') add(e.step, e.system); if (e.system === 'human') add(e.step, 'you'); });

  const fields: Record<string, Field> = {};
  const hint = events.find((e) => e.step === 'apply' && e.data.phase === 'hint');
  hint?.data.filled?.forEach((f: any) => (fields[f.field] = { by: snap.context.undone.includes(f.field) ? 'undone' : 's1', value: f.value, p: f.p }));
  hint?.data.escalate?.forEach((f: any) => (fields[f.field] = { by: 'escalated', value: '', p: f.p }));
  events.filter((e) => e.escalated_from === 's1' && e.data.phase === 'progress')
    .forEach((e) => (fields[e.data.field] = { by: 's2esc', value: e.data.value, p: fields[e.data.field]?.p }));

  return {
    state, ...vw, wait: (COPY.waits as Record<string, string>)[state] ?? null, who, fields,
    s2calls: events.filter((e) => e.si_used && e.data.phase === 'thinking').length,
    s2hits: events.filter((e) => e.si_used && e.cache === 'hit').length,
  };
}

// Ranked rows as received from the core: preference, general and combined, each with its coverage. Display only.
export interface Layer { score: number | null; coverage: number }
export interface RankedRow { id: string; firm: string; role: string; preference: Layer | null; general: Layer | null; combined: Layer | null; vetoed: boolean }
export interface LayerWhy { used: string[]; unknown: string[] }

const layer = (l: any): Layer | null => (l ? { score: l.score ?? null, coverage: l.coverage } : null);
const why = (l: any): LayerWhy => ({ used: l?.factors_used ?? [], unknown: l?.unknown_factors ?? [] });

// Marks sent by the core on a ranked row: thin (hire odds rest on one input), veto (hard red flag),
// pending (work rights wait on a stated remote scope). Read, never derived.
export function rowMarks(r: any): string[] {
  const m: string[] = [];
  if (r.thin === true) m.push('thin');
  if (r.vetoed === true) m.push('veto');
  if (r.work_rights === 'pending') m.push('pending');
  return m;
}

// Why, per layer: factors used and unknown, as sent.
export const rowWhy = (r: any) => ({ preference: why(r.preference), general: why(r.general), combined: why(r.combined) });

export function rankedRows(events: CoreEvent[]): RankedRow[] {
  const last = events.filter((e) => Array.isArray(e.data.ranked)).at(-1);
  return (last?.data.ranked ?? []).map((r: any) => ({
    id: r.id, firm: r.firm, role: r.role,
    preference: layer(r.preference), general: layer(r.general), combined: layer(r.combined), vetoed: r.vetoed === true,
  }));
}

// Plain words: "63 out of 100, 47% of the inputs known", "unknown", or "not sent".
export const layerText = (l: Layer | null) =>
  !l ? 'not sent' : l.score === null ? 'unknown' : `${Math.round(l.score * 100)} out of 100, ${Math.round(l.coverage * 100)}% of the inputs known`;
