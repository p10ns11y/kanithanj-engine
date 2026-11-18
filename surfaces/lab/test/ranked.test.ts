// Ranked rows show preference, general and combined with coverage exactly as the core sent them. Synthetic rows.
import { describe, it, expect } from 'vitest';
import { rankedRows, layerText } from '../src/view';
import type { CoreEvent } from '../src/contract';

const ev = (data: any): CoreEvent => ({ t: 1, run_id: 'run-x', step: 'pick', status: 'needs_user', system: 'det', si_used: false, confidence: null, model: null, escalated_from: null, cache: null, data });
const row = { id: 'p1', firm: 'Synthco', role: 'Engineer', score: 0.9, preference: { score: 0.62, coverage: 0.94, factors_used: ['flow'] },
  general: { score: null, coverage: 0, factors_used: [] }, combined: { score: 0.62, coverage: 0.47 }, vetoed: false };

describe('rankedRows', () => {
  it('takes the three layers as received, nothing recomputed', () =>
    expect(rankedRows([ev({ ranked: [row] })])).toEqual([{ id: 'p1', firm: 'Synthco', role: 'Engineer',
      preference: { score: 0.62, coverage: 0.94 }, general: { score: null, coverage: 0 }, combined: { score: 0.62, coverage: 0.47 }, vetoed: false }]));
  it('uses the latest ranked event', () =>
    expect(rankedRows([ev({ ranked: [row] }), ev({ phase: 'x' }), ev({ ranked: [{ ...row, id: 'p2', vetoed: true }] })]).map((r) => [r.id, r.vetoed])).toEqual([['p2', true]]));
  it('missing layers are null, missing score is null, vetoed only when true', () =>
    expect(rankedRows([ev({ ranked: [{ id: 'p3', firm: 'F', role: 'R', general: { coverage: 0.5 }, vetoed: 'yes' }] })])[0])
      .toEqual({ id: 'p3', firm: 'F', role: 'R', preference: null, general: { score: null, coverage: 0.5 }, combined: null, vetoed: false }));
  it('no ranked event gives no rows', () => expect(rankedRows([ev({ ranked: 'x' }), ev({})])).toEqual([]));
});

describe('layerText', () => {
  it.each([[{ score: 0.6279, coverage: 0.47 }, '63 out of 100, 47% of the inputs known'], [{ score: null, coverage: 0 }, 'unknown'],
    [{ score: 1, coverage: 1 }, '100 out of 100, 100% of the inputs known'], [{ score: 0, coverage: 0.355 }, '0 out of 100, 36% of the inputs known'], [null, 'not sent']])('%j -> %s', (l, s) => expect(layerText(l as any)).toBe(s));
  it('does not print a raw score like 0.780 (100% known)', () => expect(layerText({ score: 0.78, coverage: 1 })).not.toMatch(/\d\.\d{3}/));
});
