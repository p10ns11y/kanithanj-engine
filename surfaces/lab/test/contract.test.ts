import { describe, it, expect, beforeAll } from 'vitest';
import type { CoreEvent } from '../src/contract';

import { parseStream, SYSTEMS } from '../src/contract';
import { LINES, RAW } from './fixture';

const FIELDS = ['t', 'run_id', 'step', 'status', 'system', 'si_used', 'confidence', 'model', 'escalated_from', 'cache', 'data'];
// Parsed in beforeAll, not at module load, so a throwing parser fails tests (a mutant kill).
let events: CoreEvent[] = [];
beforeAll(() => { events = parseStream(RAW); });

describe('golden fixture, field for field', () => {
  it('parses every line', () => expect(events).toHaveLength(LINES.length));
  LINES.forEach((line, i) => {
    it(`line ${i + 1} (${line.step}.${line.status} @${line.t}) round-trips unchanged`, () => {
      expect(Object.keys(events[i]).sort()).toEqual([...FIELDS].sort());
      for (const f of FIELDS) expect(events[i][f as keyof typeof events[number]]).toEqual(line[f]);
    });
  });
  it('system is det/s1/s2/human', () => events.forEach((e) => expect(SYSTEMS).toContain(e.system)));
  it('si_used is true exactly on s2', () => events.forEach((e) => expect(e.si_used).toBe(e.system === 's2')));
  it('confidence only on s1, in [0,1]', () => events.forEach((e) => {
    if (e.system === 's1') expect(e.confidence).toBeGreaterThanOrEqual(0), expect(e.confidence).toBeLessThanOrEqual(1);
    else expect(e.confidence).toBeNull();
  }));
  it('escalated_from is null or s1, and only on s2', () => events.forEach((e) => {
    expect([null, 's1']).toContain(e.escalated_from);
    if (e.escalated_from) expect(e.system).toBe('s2');
  }));
  it('cache is null on det/human, hit|miss on s1/s2', () => events.forEach((e) => {
    if (e.system === 'det' || e.system === 'human') expect(e.cache).toBeNull();
    else expect(['hit', 'miss']).toContain(e.cache);
  }));
  it('one run_id, time monotonic', () => {
    expect(new Set(events.map((e) => e.run_id)).size).toBe(1);
    events.forEach((e, i) => i && expect(e.t).toBeGreaterThanOrEqual(events[i - 1].t));
  });
  it('rejects a line missing a contract field', () => {
    const bad = { ...LINES[0] }; delete bad.cache;
    expect(() => parseStream(JSON.stringify(bad))).toThrow(/cache/);
  });
  it('rejects an unknown system', () => {
    expect(() => parseStream(JSON.stringify({ ...LINES[0], system: 'llm' }))).toThrow(/system/);
  });
});
