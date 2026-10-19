import { describe, it, expect, beforeAll } from 'vitest';
import type { CoreEvent } from '../src/contract';

import { parseStream } from '../src/contract';
import { RAW } from './fixture';

// Parsed in beforeAll, not at module load, so a throwing parser fails tests (a mutant kill).
let ev: CoreEvent[] = [];
beforeAll(() => { ev = parseStream(RAW); });
let s1: CoreEvent[] = [];
beforeAll(() => { s1 = ev.filter((e) => e.system === 's1'); });
// Steps whose outcome reaches an employer: the pick, the answers, the submit, the follow-up text.
const EMPLOYER_FACING = ['pick.done', 'pack.needs_user', 'pack.done', 'confirm.done', 'followup.done'];

describe('S1 rules (asserted on the core stream; the lab only displays them)', () => {
  it('S1 acts alone only when reversible', () => s1.filter((e) => e.data.mode === 'acts').forEach((e) => expect(e.data.reversible).toBe(true)));
  it('every S1 fill is at or above its threshold', () => s1.filter((e) => e.data.filled).forEach((e) =>
    e.data.filled.forEach((f: any) => expect(f.p).toBeGreaterThanOrEqual(e.data.accept_hi))));
  it('every field below threshold escalates to S2', () => s1.filter((e) => e.data.escalate).forEach((e) =>
    e.data.escalate.forEach((f: any) => {
      expect(f.p).toBeLessThan(e.data.accept_hi);
      expect(ev.some((x) => x.system === 's2' && x.escalated_from === 's1' && x.data.field === f.field && x.t > e.t)).toBe(true);
    })));
  it('nothing employer-facing is decided by S1', () => ev.filter((e) => EMPLOYER_FACING.includes(`${e.step}.${e.status}`))
    .forEach((e) => expect(e.system).not.toBe('s1')));
  it('submit is confirmed by the human only', () => expect(ev.find((e) => e.step === 'confirm' && e.status === 'done')!.system).toBe('human'));
  it('S2 never sends: follow-up send stays with you', () => expect(ev.find((e) => e.step === 'followup' && e.status === 'done')!.data.send).toBe('you'));
  it('S1 never closes a step: no S1 done/needs_user', () => s1.forEach((e) => expect(e.status).toBe('running')));
  it('S1 never invents an answer, only hints', () => s1.forEach((e) => expect(e.data.phase).toBe('hint')));
});
