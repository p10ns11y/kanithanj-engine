// Live run (KSP-55 live): one chosen posting -> the `serve --loop` command lines that drive the R1 loop for it.
// The lab only sends commands the person tapped; `apply` prints the URL and `submitted` is only sent after his tap.
import type { Posting } from './search';

// Deterministic short hash (djb2, base36) for run and posting ids.
export function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}
export const runIdOf = (key: string, today: string) => `run-live-${today}-${hash(key)}`;
export const postingIdOf = (p: Posting) => `${p.firm.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'job'}-${hash(p.key)}`;

// The core's postings.json shape for one posting. Work rights are left "unknown": the core and he decide, not the lab.
export function corePosting(p: Posting, now: string) {
  return {
    posting_id: postingIdOf(p), url: p.url, firm: p.firm, title: p.title, source: p.sources[0] ?? 'lab', fetched_at: now,
    content_hash: '', open: p.status !== 'closed', published_at: p.posted ? `${p.posted}T00:00:00+00:00` : null,
    location: p.location, country: p.region === 'SE' ? 'SE' : null, remote: p.workplace === 'remote', work_permit: 'unknown',
  };
}
// Same age window as the core profile. A posting the source still lists stays live (listed beats age);
// this number is not a second freshness rule.
export const PROFILE = { max_age_days: 21, daily_cap: 7, max_active_per_firm: 1, reject_window_days: 90 };

const cmd = (args: string[]) => JSON.stringify({ op: 'cmd', args });
export const loopCmds = {
  prepare: (run: string, id: string, files: { profile: string; postings: string }) => [
    cmd(['today', '--run', run, '--profile', files.profile, '--postings', files.postings]),
    cmd(['approve', '--run', run, '--id', id]),
    cmd(['prepare', '--run', run]),
  ],
  apply: (run: string) => [cmd(['apply', '--run', run])],
  submitted: (run: string) => [cmd(['submitted', '--run', run, '--followup-days', '5'])],
  followups: () => [cmd(['followups'])],
};

// The URL the core printed for apply (first line), or null when it refused.
export const applyUrl = (ok: string | undefined) => (ok?.split('\n')[0].match(/^https?:\/\/\S+$/)?.[0] ?? null);

// Stations of a live run, read from its core events: the last status per step. A step waiting on him is "you".
export const LIVE_STATIONS = ['find', 'pick', 'why', 'pack', 'apply', 'confirm', 'followup'] as const;
export type StationState = 'done' | 'you' | 'running' | 'later';
export function stationsOf(events: { step: string; status: string }[]): { name: string; state: StationState }[] {
  const last = new Map<string, string>();
  for (const e of events) last.set(e.step, e.status);
  return LIVE_STATIONS.map((name) => {
    const s = last.get(name);
    return { name, state: s === undefined ? 'later' : s === 'done' ? 'done' : s === 'needs_user' ? 'you' : 'running' };
  });
}
