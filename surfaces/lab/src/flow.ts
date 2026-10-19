// UI-only XState v5 machine, ported from Fernway. Core events move it; user actions only enter "sent" states
// until core answers. No ranking, scoring, thresholds or wording here.
import { setup, assign } from 'xstate';

type Ev = { type: string; field?: string };
export const flow = setup({ types: { context: {} as { undone: string[] }, events: {} as Ev } }).createMachine({
  id: 'flow', initial: 'idle', context: { undone: [] },
  on: { undo_fill: { actions: assign({ undone: ({ context, event }) =>
    event.field && !context.undone.includes(event.field) ? [...context.undone, event.field] : context.undone }) } },
  states: {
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
  },
});
export type FlowState = keyof typeof flow.config.states;
