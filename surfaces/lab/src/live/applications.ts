// Applications: every job he started, whether from an answer pack or straight from the job page, with where each one
// stands. Run logs are named run-live-<date>-<hash of the posting key>, one per day it was touched; the newest wins, so
// "sent" is not forgotten the next day. Pure: the bridge passes file names, events, packs and index rows.
import { canonUrl, type Pack } from './packs';
import { hash } from './run';

export interface RunState { started: boolean; opened: boolean; sent: boolean; sentOn: string | null; due: string | null }
export interface AppRow { url: string | null; firm: string; role: string; pack: Pack | null; state: RunState }

const NONE: RunState = { started: false, opened: false, sent: false, sentOn: null, due: null };

export function runState(events: any[]): RunState {
  const last = (step: string) => events.filter((e) => e?.step === step).at(-1);
  // Opened: the core reached apply (it printed the job page for him). Sent: he confirmed it, on his own tap.
  const c = last('confirm'), sent = c?.status === 'done';
  return { started: events.length > 0, opened: !!last('apply'), sent, sentOn: sent && typeof c.ts === 'string' ? c.ts.slice(0, 10) : null, due: last('followup')?.data?.due ?? null };
}

export interface StartedJob { url: string; firm: string; role: string }

// Every live run on disk, newest day per hash, even when that job has left the search index.
// `posting` reads the saved posting for the run (null when nothing was saved). Events are the run log.
export function startedJobs(
  files: string[],
  posting: (run: string) => StartedJob | null,
  events: (run: string) => any[],
): { url: string; firm: string; role: string; state: RunState }[] {
  const newest = new Map<string, string>();
  for (const f of files) {
    if (!f.startsWith('run-live-') || !f.endsWith('.jsonl')) continue;
    const run = f.slice(0, -'.jsonl'.length);
    const id = run.split('-').at(-1) ?? '';
    const prev = newest.get(id);
    if (!prev || run > prev) newest.set(id, run);
  }
  const out: { url: string; firm: string; role: string; state: RunState }[] = [];
  for (const run of newest.values()) {
    const p = posting(run);
    if (!p?.url) continue;
    out.push({ url: p.url, firm: p.firm, role: p.role, state: runState(events(run)) });
  }
  return out;
}

// The newest run for this posting key, by date in the name, or null.
export function latestRun(files: string[], key: string): string | null {
  const tail = `-${hash(key)}.jsonl`;
  return files.filter((f) => f.startsWith('run-live-') && f.endsWith(tail)).sort().at(-1)?.slice(0, -'.jsonl'.length) ?? null;
}

// Packs and started runs, one row per job (by link). Names come from the job list when it knows the link (the pack
// title is his own writing), else from the pack. Still to send comes first, then sent, soonest follow-up first.
type Names = (url: string) => { firm: string; role: string } | null;
export function applicationsOf(packs: Pack[], runs: { url: string; firm: string; role: string; state: RunState }[], names: Names = () => null): AppRow[] {
  const rows = new Map<string, AppRow>();
  for (const p of packs) rows.set(p.url ? canonUrl(p.url) : `pack:${p.id}`, { url: p.url, ...((p.url && names(p.url)) || { firm: p.firm, role: p.role }), pack: p, state: NONE });
  for (const r of runs) {
    const k = canonUrl(r.url), had = rows.get(k);
    rows.set(k, had ? { ...had, state: r.state } : { url: r.url, firm: r.firm, role: r.role, pack: null, state: r.state });
  }
  const rank = (a: AppRow) => (a.state.sent ? 1 : 0);
  return [...rows.values()].sort((a, b) => rank(a) - rank(b) || (a.state.due ?? '9').localeCompare(b.state.due ?? '9'));
}
