// AG-UI client: SSE parsing, the fixture replay with no core running, live read, and lossless round trip.
import { describe, it, expect } from 'vitest';
import { parseSse, toAgui, toSse, fromAgui, replayFixture, readRun } from '../src/agui';
import { parseStream } from '../src/contract';
import { selectView } from '../src/view';
import { LINES, RAW } from './fixture';

describe('parseSse', () => {
  it('one frame per data block, other fields and empty blocks ignored', () =>
    expect(parseSse('event: x\ndata: {"type":"A"}\n\n\n\nid: 1\n\ndata: {"type":"B"}\n\n')).toEqual([{ type: 'A' }, { type: 'B' }]));
  it('joins multi-line data and accepts CRLF', () =>
    expect(parseSse('data: {"type":\r\ndata: "C"}\r\n\r\n')).toEqual([{ type: 'C' }]));
  it('trims after the data: prefix', () => expect(parseSse('data:{"type":"D"}\n\n')).toEqual([{ type: 'D' }]));
  it('throws on bad JSON', () => expect(() => parseSse('data: {nope\n\n')).toThrow());
  it('empty text gives no frames', () => expect(parseSse('')).toEqual([]));
});

describe('toAgui mirrors the core adapter and keeps rawEvent', () => {
  it('frames by status', () => {
    const ev = parseStream(RAW);
    const f = toAgui(ev);
    expect(f[0]).toEqual({ type: 'RUN_STARTED', threadId: 'run-0007', runId: 'run-0007' });
    expect(f.at(-1)).toEqual({ type: 'RUN_FINISHED', threadId: 'run-0007', runId: 'run-0007' });
    expect(f.length).toBe(2 + 2 * ev.length);
    ev.forEach((e, i) => {
      const step = f[1 + 2 * i], delta = f[2 + 2 * i];
      expect(step.rawEvent).toEqual(e);
      expect(delta).toEqual({ type: 'STATE_DELTA', delta: [{ op: 'add', path: `/steps/${e.step}`, value: e.data }], rawEvent: e });
      if (e.status === 'running') expect(step).toMatchObject({ type: 'STEP_STARTED', stepName: e.step });
      else if (e.status === 'done') expect(step).toMatchObject({ type: 'STEP_FINISHED', stepName: e.step });
      else if (e.status === 'needs_user')
        expect(step).toMatchObject({ type: 'CUSTOM', name: 'needs_user', value: { step: e.step, awaits: e.data.awaits, actions: e.data.actions } });
      else expect(step).toMatchObject({ type: 'CUSTOM', name: `step_${e.status}`, value: { step: e.step } });
    });
    expect(new Set(ev.map((e) => e.status)).size).toBeGreaterThan(3);
  });
  it('empty run', () => expect(toAgui([])).toEqual([{ type: 'RUN_STARTED', threadId: '', runId: '' }, { type: 'RUN_FINISHED', threadId: '', runId: '' }]));
  it('toSse writes one data block per frame', () => expect(toSse([{ type: 'A' }, { type: 'B' }])).toBe('data: {"type":"A"}\n\ndata: {"type":"B"}\n\n'));
});

describe('fixture replay with no core running', () => {
  it('gives back every fixture event, unchanged, through the contract parser', () => {
    const r = replayFixture(RAW);
    expect(r.lossy).toBe(0);
    expect(r.events).toEqual(LINES);
  });
  it('drives the view to the end', () => expect(selectView(replayFixture(RAW).events, []).station).toBe('followup'));
  it('a bad event inside the stream is rejected by the contract parser', () => {
    const f = toAgui(parseStream(RAW));
    (f[1].rawEvent as any).system = 'llm';
    expect(() => fromAgui(f)).toThrowError(new Error('bad system llm'));
  });
});

describe('fromAgui', () => {
  it('step frames without rawEvent are counted lossy, never rebuilt', () => {
    const r = fromAgui([{ type: 'RUN_STARTED' }, { type: 'STEP_STARTED', stepName: 'find' }, { type: 'STEP_FINISHED' }, { type: 'CUSTOM', name: 'needs_user' },
      { type: 'STATE_DELTA', delta: [] }, { type: 'RUN_FINISHED' }]);
    expect(r).toEqual({ events: [], lossy: 3 });
  });
  it('non-step frames are skipped even with rawEvent', () =>
    expect(fromAgui([{ type: 'STATE_DELTA', rawEvent: LINES[0] }, { type: 'RUN_STARTED', rawEvent: LINES[0] }])).toEqual({ events: [], lossy: 0 }));
});

describe('readRun (live serve --agui)', () => {
  it('GETs /runs/<id> as an event stream and parses the frames', async () => {
    const calls: any[] = [];
    const get = (async (url: string, init: any) => { calls.push([url, init]); return new Response(toSse(toAgui(parseStream(RAW)))); }) as any;
    const r = await readRun('http://127.0.0.1:47811', 'run-0007', get);
    expect(calls).toEqual([['http://127.0.0.1:47811/runs/run-0007', { headers: { accept: 'text/event-stream' } }]]);
    expect(r.events).toEqual(LINES);
  });
  it('a stream from the current core adapter (no rawEvent) is reported lossy', async () => {
    const plain = toAgui(parseStream(RAW)).map(({ rawEvent, ...f }) => f);
    const r = await readRun('http://x', 'run-0007', (async () => new Response(toSse(plain))) as any);
    expect(r.events).toEqual([]);
    expect(r.lossy).toBe(LINES.length);
  });
  it('non-200 throws with the status', async () =>
    await expect(readRun('http://x', 'run-0007', (async () => new Response('no', { status: 404 })) as any)).rejects.toThrowError(new Error('agui 404')));
});
