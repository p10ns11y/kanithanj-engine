import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { chartMachine, leaves, runPath } from '../src/charts';
import { createActor } from 'xstate';

const dir = new URL('../../../contract/statecharts/', import.meta.url);
const defs: Record<string, { id: string }> = {
  app: JSON.parse(readFileSync(new URL('app.json', dir), 'utf8')),
  queue: JSON.parse(readFileSync(new URL('profile-queue.json', dir), 'utf8')),
  claim: JSON.parse(readFileSync(new URL('claim.json', dir), 'utf8')),
  first_run: JSON.parse(readFileSync(new URL('first-run.json', dir), 'utf8')),
};
type Row = { chart: string; guards: Record<string, boolean>; events: string[]; configs: string[][] };

describe('Rust core and XState agree on every generated path', () => {
  for (const id of Object.keys(defs)) {
    const rows: Row[] = readFileSync(new URL(`paths/${id}.jsonl`, dir), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    it(`${id}: ${rows.length} paths`, () => {
      expect(rows.length).toBeGreaterThan(5);
      for (const r of rows) {
        const sorted = (c: string[][]) => c.map((x) => [...x].sort());
        expect(sorted(runPath(defs[r.chart], r.guards, r.events)), r.events.join(' ')).toEqual(sorted(r.configs));
      }
    });
  }
});

describe('charts helpers', () => {
  it('leaves flattens nested and parallel values', () => {
    expect(leaves('a', 'x')).toEqual(['a.x']);
    expect(leaves('a', { s: 'b', n: { m: 'c' }, e: {} })).toEqual(['a.s.b', 'a.n.m.c', 'a.e']);
  });
  it('named guards read the table and default to false', () => {
    const def = { id: 'g', initial: 'a', states: { a: { on: { GO: [{ target: 'b', guard: 'ok' }, { target: 'c' }] } }, b: {}, c: {} } };
    expect(runPath(def, { ok: true }, ['GO'])).toEqual([['g.b']]);
    expect(runPath(def, { ok: false }, ['GO'])).toEqual([['g.c']]);
    const a = createActor(chartMachine(def, { ok: 1 as unknown as boolean })).start();
    a.send({ type: 'GO' });
    expect(a.getSnapshot().value).toBe('c');
  });
  it('runPath stops the actor', () => {
    expect(runPath(defs.claim, {}, [])).toEqual([]);
  });
});
