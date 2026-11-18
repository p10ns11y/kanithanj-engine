// The live machines, replaying the paths of docs/statecharts (Apply.tla, Question.tla) with fake ports.
import { describe, it, expect, vi } from 'vitest';
import { createActor } from 'xstate';
import { applyMachine, questionMachine, linkMachine, moodMachine, type ApplyPorts, type Loaded } from '../src/live/machines';
import type { RunState } from '../src/live/applications';

const rec = (r: Partial<RunState> = {}): RunState => ({ started: false, opened: false, sent: false, sentOn: null, due: null, ...r });
const settle = () => new Promise((r) => setTimeout(r, 0));
const until = async (a: { getSnapshot(): any }, value: string) => { for (let i = 0; i < 50 && a.getSnapshot().value !== value; i++) await settle(); return a.getSnapshot().value; };

// A fake core record behind the ports, with the same rules as the bridge.
function world(start: RunState = rec()) {
  const w = { record: start, sends: 0, runs: start.started ? 1 : 0, store: 1 };
  const loaded = (): Loaded => ({ row: { title: 'Eng' }, pack: null, run: `run-${w.store}`, record: w.record });
  const ports: ApplyPorts = {
    load: vi.fn(async () => loaded()),
    open: vi.fn(async () => {
      if (w.record.sent) return { ok: true as const, run: `run-${w.store}`, pack: null, target: 'https://jobs.example.test/1', sent: true };
      if (!w.record.started) w.runs++;
      w.record = rec({ started: true, opened: true });
      return { ok: true as const, run: `run-${w.store}`, pack: { fields: [] }, target: 'https://jobs.example.test/1', sent: false };
    }),
    send: vi.fn(async () => {
      if (!w.record.opened || w.record.sent) return { ok: false as const, problem: 'This application was never started here.' };
      w.sends++; w.record = rec({ started: true, opened: true, sent: true, due: '2030-01-06' });
      return { ok: true as const, record: w.record };
    }),
  };
  return { w, ports, freshStore: () => { w.record = rec(); w.runs = 0; w.sends = 0; w.store++; } };
}

describe('machine names', () => {
  it('each machine starts where its chart says, under its own name', () => {
    const chart = (machine: { id: string; config: { initial?: unknown; states?: object; schemas?: { events?: object } } }) => ({
      id: machine.id,
      initial: machine.config.initial,
      states: Object.keys(machine.config.states ?? {}),
      events: Object.keys(machine.config.schemas?.events ?? {}),
    });
    expect(chart(applyMachine)).toEqual({ id: 'apply', initial: 'loading', states: ['loading', 'missing', 'ready', 'opening', 'waiting', 'sending', 'sent'], events: ['open', 'sent', 'reload'] });
    expect(chart(questionMachine)).toEqual({ id: 'question', initial: 'closed', states: ['closed', 'settling', 'ready', 'answering'], events: ['ask', 'yes', 'no', 'gone'] });
    expect(chart(linkMachine)).toEqual({ id: 'link', initial: 'online', states: ['online', 'lost'], events: ['hello', 'miss'] });
    expect(chart(moodMachine)).toEqual({ id: 'mood', initial: 'idle', states: ['idle', 'thinking', 'asking', 'happy', 'sleepy'], events: ['busy', 'done', 'ask', 'answered', 'sent', 'night', 'day'] });
    const answering = questionMachine.config.states?.answering as { initial?: unknown; states?: object } | undefined;
    expect(answering?.initial).toBe('yes');
    expect(Object.keys(answering?.states ?? {})).toEqual(['yes', 'no']);
    const q = createActor(questionMachine).start();
    expect(q.getSnapshot().context).toEqual({ text: '', held: false });
    const link = createActor(linkMachine).start();
    expect(link.getSnapshot().context).toEqual({ boot: '', misses: 0 });
    const mood = createActor(moodMachine).start();
    expect(mood.getSnapshot().value).toBe('idle');
  });
});

describe('apply machine', () => {
  it('open, then sent: the page follows the record', async () => {
    const { w, ports } = world();
    const a = createActor(applyMachine, { input: { url: 'https://jobs.example.test/1', ports } }).start();
    expect(await until(a, 'ready')).toBe('ready');
    expect(a.getSnapshot().context).toMatchObject({ row: { title: 'Eng' }, pack: null, run: 'run-1', due: null, problem: '', target: null });
    a.send({ type: 'open' });
    expect(await until(a, 'waiting')).toBe('waiting');
    expect(a.getSnapshot().context.target).toBe('https://jobs.example.test/1');
    expect(a.getSnapshot().context.problem).toBe('');
    expect(a.getSnapshot().context.pack).toEqual({ fields: [] });
    expect(ports.open).toHaveBeenCalledWith('https://jobs.example.test/1', false);
    a.send({ type: 'sent' });
    expect(await until(a, 'sent')).toBe('sent');
    expect(a.getSnapshot().context.due).toBe('2030-01-06');
    expect([w.runs, w.sends]).toEqual([1, 1]);
    expect(ports.load).toHaveBeenCalledTimes(1);
  });
  it('starts where the record is: opened -> waiting, sent -> sent, unknown -> missing', async () => {
    for (const [r, place] of [[rec({ started: true, opened: true }), 'waiting'], [rec({ started: true, opened: true, sent: true }), 'sent']] as const) {
      const a = createActor(applyMachine, { input: { url: 'u', ports: world(r).ports } }).start();
      expect(await until(a, place)).toBe(place);
    }
    const ports = { ...world().ports, load: async () => null };
    expect(await until(createActor(applyMachine, { input: { url: 'u', ports } }).start(), 'missing')).toBe('missing');
    const broken = { ...world().ports, load: async () => { throw new Error('down'); } };
    const b = createActor(applyMachine, { input: { url: 'u', ports: broken } }).start();
    expect(await until(b, 'missing')).toBe('missing');
    expect(b.getSnapshot().context.problem).toMatch(/did not answer/);
  });
  // Apply.tla, SentIsTrue (old bug path): open, the store is replaced, "I sent it". Now refused, and the page is
  // drawn again from the record: never "Sent" on an empty record.
  it('a refused send never shows Sent; the page reads the record again', async () => {
    const { w, ports, freshStore } = world();
    const a = createActor(applyMachine, { input: { url: 'u', ports } }).start();
    await until(a, 'ready'); a.send({ type: 'open' }); await until(a, 'waiting');
    freshStore();
    a.send({ type: 'sent' });
    expect(await until(a, 'ready')).toBe('ready');
    expect(a.getSnapshot().context.problem).toMatch(/never started/);
    expect(w.sends).toBe(0);
  });
  // Apply.tla, OneRecord and SentOnce (old bug paths): sent, then open again. Now nothing new is recorded or sent.
  it('opening a sent job again records nothing and sends nothing', async () => {
    const { w, ports } = world();
    const a = createActor(applyMachine, { input: { url: 'u', ports } }).start();
    await until(a, 'ready'); a.send({ type: 'open' }); await until(a, 'waiting'); a.send({ type: 'sent' }); await until(a, 'sent');
    a.send({ type: 'open' });
    expect(await until(a, 'sent')).toBe('sent');
    a.send({ type: 'sent' });
    await settle();
    expect(a.getSnapshot().value).toBe('sent');
    expect([w.runs, w.sends]).toEqual([1, 1]);
  });
  it('a failed open stays ready and says why; a failed send stays waiting', async () => {
    const { ports } = world();
    const a = createActor(applyMachine, { input: { url: 'u', ports: { ...ports, open: async () => ({ ok: false, problem: 'no link' }) } } }).start();
    await until(a, 'ready'); a.send({ type: 'open' });
    await settle(); await settle();
    expect(a.getSnapshot().value).toBe('ready');
    expect(a.getSnapshot().context.problem).toBe('no link');
    const t = createActor(applyMachine, { input: { url: 'u', ports: { ...ports, open: async () => { throw new Error('x'); } } } }).start();
    await until(t, 'ready'); t.send({ type: 'open' }); await settle(); await settle();
    expect(t.getSnapshot().value).toBe('ready');
    expect(t.getSnapshot().context.problem).toMatch(/could not be opened/);
    const s = createActor(applyMachine, { input: { url: 'u', ports: { ...ports, send: async () => { throw new Error('x'); } } } }).start();
    await until(s, 'ready'); s.send({ type: 'open' }); await until(s, 'waiting'); s.send({ type: 'sent' }); await settle(); await settle();
    expect(s.getSnapshot().value).toBe('waiting');
    expect(s.getSnapshot().context.problem).toMatch(/not written down/);
    const n = createActor(applyMachine, { input: { url: 'u', ports: { ...ports, send: async () => ({ ok: true, record: rec({ opened: true }) }) } } }).start();
    await until(n, 'ready'); n.send({ type: 'open' }); await until(n, 'waiting'); n.send({ type: 'sent' }); await until(n, 'waiting');
    expect(n.getSnapshot().context.problem).toMatch(/does not show it as sent/);
  });
  it('reload reads the record again from anywhere', async () => {
    const { ports } = world();
    const a = createActor(applyMachine, { input: { url: 'u', ports } }).start();
    await until(a, 'ready');
    a.send({ type: 'reload' });
    expect(a.getSnapshot().value).toBe('loading');
    expect(await until(a, 'ready')).toBe('ready');
    expect(ports.load).toHaveBeenCalledTimes(2);
  });
  it('keeps a loaded pack and due when opening does not replace them', async () => {
    const pack = { fields: ['keep'] };
    const record = rec({ due: '2030-02-02' });
    const { ports } = world(record);
    ports.load = vi.fn(async () => ({ row: { title: 'Eng' }, pack, run: 'run-9', record }));
    ports.open = vi.fn(async () => ({ ok: true as const, run: 'run-9', pack: null, target: 'https://jobs.example.test/9', sent: false }));
    const a = createActor(applyMachine, { input: { url: 'keep', ports } }).start();
    expect(await until(a, 'ready')).toBe('ready');
    expect(a.getSnapshot().context).toMatchObject({ pack, run: 'run-9', due: '2030-02-02' });
    a.send({ type: 'open' });
    expect(await until(a, 'waiting')).toBe('waiting');
    expect(ports.open).toHaveBeenCalledWith('keep', true);
    expect(a.getSnapshot().context.pack).toEqual(pack);
    expect(a.getSnapshot().context.problem).toBe('');
  });
  it('shows nothing until the record answers, then clears a problem before opening again', async () => {
    let release: (v: Loaded) => void = () => {};
    let openImpl: ApplyPorts['open'] = async () => ({ ok: false, problem: 'no link' });
    let sendImpl: ApplyPorts['send'] = () => new Promise(() => {});
    const { ports } = world();
    ports.load = vi.fn(() => new Promise<Loaded>((r) => { release = r; }));
    ports.open = vi.fn((url, hasPack) => openImpl(url, hasPack));
    ports.send = vi.fn((run) => sendImpl(run));
    const a = createActor(applyMachine, { input: { url: 'u', ports } }).start();
    expect(a.getSnapshot()).toMatchObject({ value: 'loading', context: { run: '', problem: '' } });
    release({ row: { title: 'Eng' }, pack: null, run: null as unknown as string, record: rec() });
    expect(await until(a, 'ready')).toBe('ready');
    expect(a.getSnapshot().context.run).toBe('');
    a.send({ type: 'open' });
    await settle(); await settle();
    expect(a.getSnapshot().context.problem).toBe('no link');
    openImpl = async () => ({ ok: true, run: 'run-2', pack: null, target: 'https://jobs.example.test/2', sent: false });
    a.send({ type: 'open' });
    expect(await until(a, 'waiting')).toBe('waiting');
    expect(a.getSnapshot().context.problem).toBe('');
    sendImpl = async () => { throw new Error('x'); };
    a.send({ type: 'sent' });
    await settle(); await settle();
    expect(a.getSnapshot()).toMatchObject({ value: 'waiting', context: { problem: 'That was not written down: no answer from the app. Nothing was changed.' } });
    let releaseSend: (v: { ok: true; record: RunState }) => void = () => {};
    sendImpl = () => new Promise((r) => { releaseSend = r; });
    a.send({ type: 'sent' });
    await settle();
    expect(a.getSnapshot()).toMatchObject({ value: 'sending', context: { problem: '' } });
    releaseSend({ ok: true, record: rec({ started: true, opened: true, sent: true, due: '2030-03-03' }) });
    expect(await until(a, 'sent')).toBe('sent');
  });
});

describe('question machine', () => {
  it('a yes while the question is being read is held, never answered', () => {
    vi.useFakeTimers();
    const q = createActor(questionMachine).start();
    q.send({ type: 'ask', text: 'Mark “Rust” as not true?' });
    expect(q.getSnapshot()).toMatchObject({ value: 'settling', context: { held: false } });
    q.send({ type: 'yes' });
    expect(q.getSnapshot().value).toBe('settling');
    expect(q.getSnapshot().context.held).toBe(true);
    vi.advanceTimersByTime(599);
    expect(q.getSnapshot().value).toBe('settling');
    vi.advanceTimersByTime(1);
    expect(q.getSnapshot().value).toBe('ready');
    q.send({ type: 'yes' });
    expect(q.getSnapshot().value).toEqual({ answering: 'yes' });
    q.send({ type: 'gone' });
    expect(q.getSnapshot().value).toBe('closed');
    vi.useRealTimers();
  });
  // Question.tla, YesMeansWhatYouRead (old bug path): another tab asks a different question. The yes waits until
  // the new question has been read.
  it('a different question replaces the one on screen and must be read first', () => {
    vi.useFakeTimers();
    const q = createActor(questionMachine).start();
    q.send({ type: 'ask', text: 'fact 1?' }); vi.advanceTimersByTime(600);
    q.send({ type: 'ask', text: 'fact 1?' });
    expect(q.getSnapshot().value).toBe('ready');
    q.send({ type: 'ask', text: 'fact 2?' });
    expect(q.getSnapshot()).toMatchObject({ value: 'settling', context: { text: 'fact 2?' } });
    q.send({ type: 'yes' });
    expect(q.getSnapshot().value).toBe('settling');
    vi.advanceTimersByTime(600);
    q.send({ type: 'no' });
    expect(q.getSnapshot().value).toEqual({ answering: 'no' });
    q.send({ type: 'ask', text: 'fact 3?' });
    expect(q.getSnapshot()).toMatchObject({ value: 'settling', context: { text: 'fact 3?', held: false } });
    q.send({ type: 'ask', text: 'fact 4?' });
    expect(q.getSnapshot()).toMatchObject({ value: 'settling', context: { text: 'fact 4?' } });
    q.send({ type: 'no' });
    expect(q.getSnapshot().value).toEqual({ answering: 'no' });
    q.send({ type: 'gone' });
    q.send({ type: 'ask' });
    expect(q.getSnapshot().context.text).toBe('');
    q.send({ type: 'gone' });
    expect(q.getSnapshot().value).toBe('closed');
    vi.useRealTimers();
  });
});

describe('link machine', () => {
  it('says when the app is back, and when it came back on another start', () => {
    const l = createActor(linkMachine).start();
    const said: string[] = [];
    l.on('*', (e: { type: string }) => said.push(e.type));
    l.send({ type: 'hello', boot: 'b1' });
    l.send({ type: 'hello', boot: 'b1' });
    expect(said).toEqual([]);
    l.send({ type: 'miss' }); l.send({ type: 'miss' });
    expect(l.getSnapshot()).toMatchObject({ value: 'lost', context: { misses: 2 } });
    l.send({ type: 'hello', boot: 'b1' });
    expect(l.getSnapshot()).toMatchObject({ value: 'online', context: { misses: 0 } });
    l.send({ type: 'hello', boot: 'b2' });
    l.send({ type: 'miss' }); l.send({ type: 'hello', boot: 'b3' });
    expect(said).toEqual(['back', 'restarted', 'restarted']);
    l.send({ type: 'hello' });
    expect(l.getSnapshot().context.boot).toBe('');
    const m = createActor(linkMachine).start(); m.send({ type: 'miss' });
    const s2: string[] = []; m.on('*', (e: { type: string }) => s2.push(e.type)); m.send({ type: 'hello', boot: 'x' });
    expect(s2).toEqual(['back']);
  });
});

describe('Kani mood', () => {
  it('follows true events, and happy and thinking fade back on their own', () => {
    vi.useFakeTimers();
    const m = createActor(moodMachine).start();
    const v = () => m.getSnapshot().value;
    m.send({ type: 'busy' }); expect(v()).toBe('thinking');
    m.send({ type: 'done' }); expect(v()).toBe('idle');
    m.send({ type: 'busy' }); vi.advanceTimersByTime(8000); expect(v()).toBe('idle');
    m.send({ type: 'sent' }); expect(v()).toBe('happy');
    vi.advanceTimersByTime(2399); expect(v()).toBe('happy');
    vi.advanceTimersByTime(1); expect(v()).toBe('idle');
    m.send({ type: 'ask' }); expect(v()).toBe('asking');
    m.send({ type: 'busy' }); expect(v()).toBe('asking');
    m.send({ type: 'answered' }); expect(v()).toBe('idle');
    m.send({ type: 'night' }); expect(v()).toBe('sleepy');
    m.send({ type: 'busy' }); expect(v()).toBe('thinking');
    m.send({ type: 'done' }); m.send({ type: 'night' }); m.send({ type: 'day' }); expect(v()).toBe('idle');
    m.send({ type: 'night' }); m.send({ type: 'sent' }); expect(v()).toBe('happy');
    vi.useRealTimers();
  });
});
