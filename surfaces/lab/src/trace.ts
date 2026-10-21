// Step trace model (KSP-60): one segment per step, from core events only (times, lanes, waits). Pure, seek-safe:
// the same t always gives the same events and the same progress, forward or back. No rules or scores.
import type { CoreEvent } from './contract';
import { LANE_TAG } from './screen';

export interface Segment { step: string; start: number; end: number; lanes: string[]; waits: boolean }

const TAG: Record<string, string> = { det: LANE_TAG.det, s1: LANE_TAG.s1, s2: LANE_TAG.s2, human: LANE_TAG.you };

export function segments(events: CoreEvent[]): Segment[] {
  const out: Segment[] = [];
  for (const e of events) {
    let s = out.find((x) => x.step === e.step);
    if (!s) { s = { step: e.step, start: e.t, end: e.t, lanes: [], waits: false }; out.push(s); }
    s.end = e.t;
    if (!s.lanes.includes(TAG[e.system])) s.lanes.push(TAG[e.system]);
    if (e.status === 'needs_user') s.waits = true;
  }
  return out;
}

// Events the screen shows at time t (seek).
export const eventsAt = (events: CoreEvent[], t: number) => events.filter((e) => e.t <= t);

// 0..1 per segment at time t; a one-instant segment is 0 before it and 1 from it on.
export function progressAt(segs: Segment[], t: number): number[] {
  return segs.map((s) => (s.end === s.start ? (t >= s.start ? 1 : 0) : Math.min(1, Math.max(0, (t - s.start) / (s.end - s.start)))));
}

// The whole run's span, for the scrubber.
export const span = (segs: Segment[]) => ({ start: segs[0]?.start ?? 0, end: segs.at(-1)?.end ?? 0 });
