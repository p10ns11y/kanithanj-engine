// UI-only XState v6 machine, ported from Fernway. Core events move it; user actions only enter "sent" states
// until core answers. No ranking, scoring, thresholds or wording here. The table below is the whole flow: each state
// and, per event, the state it goes to; `undo_fill` only records a field and never moves.
import { createMachine, types } from 'xstate';

const TABLE = {
    idle: { on: { 'find.started': 'finding' } },
    finding: { on: { 'find.done': 'found' } },
    found: { on: { 'pick.hint': 'ranked' } },
    ranked: { on: { choose: 'chosenSent', 'pick.done': 'chosen' } },
    chosenSent: { on: { 'pick.done': 'chosen' } },
    chosen: { on: { 'why.thinking': 'reasoning' } },
    reasoning: { on: { 'why.done': 'reasoned' } },
    reasoned: { on: { 'pack.hint': 'packHinted' } },
    packHinted: { on: { 'pack.thinking': 'drafting' } },
    drafting: { on: { 'pack.needs_user': 'answerWaits', 'pack.done': 'packed' } },
    answerWaits: { on: { approve_answer: 'answerSent', 'pack.done': 'packed' } },
    answerSent: { on: { 'pack.done': 'packed' } },
    packed: { on: { 'apply.started': 'applying' } },
    applying: { on: { 'apply.hint': 'prefilled' } },
    prefilled: { on: { 'apply.thinking.escalated': 'escalating', 'apply.thinking': 'writing' } },
    escalating: { on: { 'apply.progress.escalated': 'resolved' } },
    resolved: { on: { 'apply.thinking': 'writing' } },
    writing: { on: { 'apply.needs_user': 'fieldWaits' } },
    fieldWaits: { on: { show_field: 'focusing', 'apply.focus_field.done': 'focused', 'confirm.needs_user': 'confirmWaits' } },
    focusing: { on: { 'apply.focus_field.done': 'focused', 'apply.focus_field.failed': 'fieldWaits' } },
    focused: { on: { 'confirm.needs_user': 'confirmWaits' } },
    confirmWaits: { on: { confirm_submitted: 'confirmSent', 'confirm.done': 'confirmed' } },
    confirmSent: { on: { 'confirm.done': 'confirmed' } },
    confirmed: { on: { 'followup.hint': 'timed' } },
    timed: { on: { 'followup.thinking': 'followDrafting' } },
    followDrafting: { on: { 'followup.done': 'followReady' } },
    followReady: {},
} as const;
export type FlowState = keyof typeof TABLE;

type Node = { on?: Record<string, { target: string }> };
const states = Object.fromEntries(Object.entries(TABLE).map(([name, n]) => [name,
  'on' in n ? { on: Object.fromEntries(Object.entries(n.on as Record<string, string>).map(([e, t]) => [e, { target: t }])) } : {}])) as Record<FlowState, Node>;

export const flow = createMachine({
  id: 'flow', initial: 'idle',
  schemas: { context: types<{ undone: string[] }>() },
  context: { undone: [] as string[] },
  on: {
    undo_fill: ({ context, event }) => {
      const field = (event as { field?: string }).field;
      return { context: { undone: field && !context.undone.includes(field) ? [...context.undone, field] : context.undone } };
    },
  },
  states,
});
