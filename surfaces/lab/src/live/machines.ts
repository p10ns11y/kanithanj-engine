// The live app's state machines (XState v6). Each one is the only place its states live; the page draws a snapshot
// and sends events. Effects (requests) come in as ports, so tests drive the machines with fakes. The rules they keep
// are the ones checked in docs/statecharts (Apply.tla, Question.tla): the page shows only what the record says, a
// yes answers only the question that was read, and a page that outlived its data store reads it again.
import { createAsyncLogic, createMachine, types } from 'xstate';
import type { RunState } from './applications';

// ---------- one job's application ----------
export interface Loaded { row: unknown; pack: unknown; run: string; record: RunState }
export interface ApplyPorts {
  load(url: string): Promise<Loaded | null>;
  // Makes answers ready if there are none, prepares the run, and returns the page to open (or why not).
  open(url: string, hasPack: boolean): Promise<{ ok: true; run: string; pack: unknown; target: string | null; sent: boolean } | { ok: false; problem: string }>;
  send(run: string): Promise<{ ok: true; record: RunState } | { ok: false; problem: string }>;
}
export interface ApplyCtx { url: string; ports: ApplyPorts; row: unknown; pack: unknown; run: string; due: string | null; problem: string; target: string | null }

const load = createAsyncLogic<Loaded | null, { ports: ApplyPorts; url: string }>({ run: ({ input }) => input.ports.load(input.url) });
const open = createAsyncLogic<Awaited<ReturnType<ApplyPorts['open']>>, { ports: ApplyPorts; url: string; hasPack: boolean }>({ run: ({ input }) => input.ports.open(input.url, input.hasPack) });
const send = createAsyncLogic<Awaited<ReturnType<ApplyPorts['send']>>, { ports: ApplyPorts; run: string }>({ run: ({ input }) => input.ports.send(input.run) });

// Where a loaded record puts the page: the record decides, never this browser.
const placeOf = (l: Loaded | null) => (!l ? 'missing' : l.record.sent ? 'sent' : l.record.opened ? 'waiting' : 'ready');

export const applyMachine = createMachine({
  id: 'apply',
  schemas: { context: types<ApplyCtx>(), input: types<{ url: string; ports: ApplyPorts }>(), events: { open: types<{}>(), sent: types<{}>(), reload: types<{}>() } },
  context: ({ input }) => ({ url: input.url, ports: input.ports, row: null, pack: null, run: '', due: null, problem: '', target: null }),
  initial: 'loading',
  on: { reload: { target: '.loading' } },
  states: {
    loading: {
      invoke: {
        src: load,
        input: ({ context }) => ({ ports: context.ports, url: context.url }),
        onDone: ({ context, event }) => {
          const l = event.output as Loaded | null;
          return { target: placeOf(l), context: { ...context, row: l?.row ?? null, pack: l?.pack ?? null, run: l?.run ?? '', due: l?.record.due ?? null } };
        },
        onError: ({ context }) => ({ target: 'missing', context: { ...context, problem: 'The app on this computer did not answer. Try again in a moment.' } }),
      },
    },
    missing: {},
    // Nothing opened yet: one tap opens their page (answers are made ready on the way).
    ready: { on: { open: { target: 'opening' } } },
    opening: {
      entry: ({ context }) => ({ context: { ...context, problem: '', target: null } }),
      invoke: {
        src: open,
        input: ({ context }) => ({ ports: context.ports, url: context.url, hasPack: !!context.pack }),
        onDone: ({ context, event }) => {
          const r = event.output as Awaited<ReturnType<ApplyPorts['open']>>;
          if (!r.ok) return { target: 'ready', context: { ...context, problem: r.problem } };
          return { target: r.sent ? 'sent' : 'waiting', context: { ...context, run: r.run, pack: r.pack ?? context.pack, target: r.target } };
        },
        onError: ({ context }) => ({ target: 'ready', context: { ...context, problem: 'The job page could not be opened from here. Nothing was changed.' } }),
      },
    },
    // Their page is open: only his "I sent it" moves on; he can open their page again.
    waiting: { on: { sent: { target: 'sending' }, open: { target: 'opening' } } },
    sending: {
      entry: ({ context }) => ({ context: { ...context, problem: '' } }),
      invoke: {
        src: send,
        input: ({ context }) => ({ ports: context.ports, run: context.run }),
        onDone: ({ context, event }) => {
          const r = event.output as Awaited<ReturnType<ApplyPorts['send']>>;
          // Refused: say so, and read the record again (it, not this page, says where things stand).
          if (!r.ok || !r.record.sent) return { target: 'loading', context: { ...context, problem: r.ok ? 'The record does not show it as sent. Nothing was changed; try again.' : r.problem } };
          return { target: 'sent', context: { ...context, due: r.record.due } };
        },
        onError: ({ context }) => ({ target: 'waiting', context: { ...context, problem: 'That was not written down: no answer from the app. Nothing was changed.' } }),
      },
    },
    // Sent is final for this job: opening their page again changes nothing in the record.
    sent: { on: { open: { target: 'opening' } } },
  },
});
export type ApplyPlace = 'loading' | 'missing' | 'ready' | 'opening' | 'waiting' | 'sending' | 'sent';

// ---------- the final question (reject, fix) ----------
// Handler arguments for the two small machines below (their inference stalls on the self-referencing config).
type Args<C> = { context: C; event: any };
type Enq = { emit(e: { type: 'back' | 'restarted' }): void };
export interface QuestionCtx { text: string; held: boolean }
export const SETTLE = '600ms';
export const questionMachine = createMachine({
  id: 'question',
  schemas: { context: types<QuestionCtx>(), events: { ask: types<{ text?: string }>(), yes: types<{}>(), no: types<{}>(), gone: types<{}>() } },
  context: { text: '', held: false },
  initial: 'closed',
  states: {
    closed: { on: { ask: ({ context, event }: Args<any>) => ({ target: 'settling', context: { ...context, text: event.text ?? '', held: false } }) } },
    // Being read: a yes cannot happen here. It is held, and said so.
    settling: {
      timeout: SETTLE, onTimeout: { target: 'ready' },
      on: {
        yes: ({ context }: Args<any>) => ({ context: { ...context, held: true } }),
        no: { target: 'answering.no' },
        gone: { target: 'closed' },
        ask: ({ context, event }: Args<any>) => ({ target: 'settling', reenter: true, context: { ...context, text: event.text ?? '' } }),
      },
    },
    ready: {
      on: {
        yes: { target: 'answering.yes' },
        no: { target: 'answering.no' },
        gone: { target: 'closed' },
        // A different question replaced it (another tab): read the new one first.
        ask: ({ context, event }: Args<any>) => (event.text === context.text ? undefined : { target: 'settling', context: { ...context, text: event.text ?? '' } }),
      },
    },
    answering: {
      initial: 'yes',
      states: { yes: {}, no: {} },
      on: { gone: { target: 'closed' }, ask: ({ context, event }: Args<any>) => ({ target: 'settling', context: { ...context, text: event.text ?? '', held: false } }) },
    },
  },
});

// ---------- the line to the app on this computer ----------
export interface LinkCtx { boot: string; misses: number }
export const linkMachine = createMachine({
  id: 'link',
  schemas: { context: types<LinkCtx>(), events: { hello: types<{ boot?: string }>(), miss: types<{}>() }, emitted: { back: types<{}>(), restarted: types<{}>() } },
  context: { boot: '', misses: 0 },
  initial: 'online',
  states: {
    online: {
      on: {
        miss: ({ context }: Args<any>) => ({ target: 'lost', context: { ...context, misses: context.misses + 1 } }),
        // The app was started again: on another data store the page must read everything again.
        hello: ({ context, event }: Args<any>, enq: Enq) => {
          const boot = event.boot ?? '';
          if (context.boot && boot !== context.boot) enq.emit({ type: 'restarted' });
          return { context: { ...context, boot } };
        },
      },
    },
    lost: {
      on: {
        miss: ({ context }: Args<any>) => ({ context: { ...context, misses: context.misses + 1 } }),
        hello: ({ context, event }: Args<any>, enq: Enq) => {
          const boot = event.boot ?? '';
          enq.emit({ type: context.boot && boot !== context.boot ? 'restarted' : 'back' });
          return { target: 'online', context: { boot, misses: 0 } };
        },
      },
    },
  },
});

// ---------- Kani, the companion: a mood that follows true events only ----------
// idle (breathes, blinks) · thinking (the app is working) · asking (a final question waits for him) ·
// happy (the record says sent; it fades back after a moment) · sleepy (night, and nothing waits).
export const moodMachine = createMachine({
  id: 'mood',
  schemas: { events: { busy: types<{}>(), done: types<{}>(), ask: types<{}>(), answered: types<{}>(), sent: types<{}>(), night: types<{}>(), day: types<{}>() } },
  initial: 'idle',
  on: { sent: { target: '.happy' }, ask: { target: '.asking' } },
  states: {
    idle: { on: { busy: { target: 'thinking' }, night: { target: 'sleepy' } } },
    thinking: { on: { done: { target: 'idle' } }, timeout: '8s', onTimeout: { target: 'idle' } },
    asking: { on: { answered: { target: 'idle' } } },
    happy: { timeout: '2400ms', onTimeout: { target: 'idle' } },
    sleepy: { on: { day: { target: 'idle' }, busy: { target: 'thinking' } } },
  },
});
export type Mood = 'idle' | 'thinking' | 'asking' | 'happy' | 'sleepy';
