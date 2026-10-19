// Explicit transition table for the UI-only flow. Path tests derive paths from the machine itself,
// so they cannot catch a wrong target; this table pins every edge.
import { describe, it, expect } from 'vitest';
import { createActor } from 'xstate';
import { flow } from '../src/flow';

const run = (...types: (string | { type: string; field?: string })[]) => {
  const a = createActor(flow).start();
  types.forEach((t) => a.send(typeof t === 'string' ? { type: t } : t));
  const s = a.getSnapshot(); a.stop(); return s;
};
// shortest core-only route to each state, so edges can be tested from there
const TO: Record<string, string[]> = { idle: [] };
const CORE: [string, string, string][] = [
  ['idle', 'find.started', 'finding'], ['finding', 'find.done', 'found'], ['found', 'pick.hint', 'ranked'],
  ['ranked', 'pick.done', 'chosen'], ['chosen', 'why.thinking', 'reasoning'], ['reasoning', 'why.done', 'reasoned'],
  ['reasoned', 'pack.hint', 'packHinted'], ['packHinted', 'pack.thinking', 'drafting'], ['drafting', 'pack.needs_user', 'answerWaits'],
  ['answerWaits', 'pack.done', 'packed'], ['packed', 'apply.started', 'applying'], ['applying', 'apply.hint', 'prefilled'],
  ['prefilled', 'apply.thinking.escalated', 'escalating'], ['escalating', 'apply.progress.escalated', 'resolved'],
  ['resolved', 'apply.thinking', 'writing'], ['writing', 'apply.needs_user', 'fieldWaits'], ['fieldWaits', 'apply.focus_field.done', 'focused'],
  ['focused', 'confirm.needs_user', 'confirmWaits'], ['confirmWaits', 'confirm.done', 'confirmed'], ['confirmed', 'followup.hint', 'timed'],
  ['timed', 'followup.thinking', 'followDrafting'], ['followDrafting', 'followup.done', 'followReady'],
];
CORE.forEach(([from, ev, to]) => (TO[to] ??= [...TO[from], ev]));

const EDGES: [string, string, string][] = [
  ...CORE,
  ['ranked', 'choose', 'chosenSent'], ['drafting', 'pack.done', 'packed'], ['answerWaits', 'approve_answer', 'answerSent'],
  ['prefilled', 'apply.thinking', 'writing'], ['fieldWaits', 'show_field', 'focusing'], ['fieldWaits', 'confirm.needs_user', 'confirmWaits'],
  ['confirmWaits', 'confirm_submitted', 'confirmSent'],
];
const SENT: [string[], string, string][] = [
  [[...TO.ranked, 'choose'], 'pick.done', 'chosen'],
  [[...TO.answerWaits, 'approve_answer'], 'pack.done', 'packed'],
  [[...TO.fieldWaits, 'show_field'], 'apply.focus_field.done', 'focused'],
  [[...TO.fieldWaits, 'show_field'], 'apply.focus_field.failed', 'fieldWaits'],
  [[...TO.confirmWaits, 'confirm_submitted'], 'confirm.done', 'confirmed'],
];

describe('flow transition table', () => {
  it('machine id and initial state', () => { expect(flow.id).toBe('flow'); expect(run().value).toBe('idle'); });
  it('starts with nothing undone', () => expect(run().context.undone).toEqual([]));
  it.each(EDGES)('%s --%s--> %s', (from, ev, to) => expect(run(...TO[from], ev).value).toBe(to));
  it.each(SENT)('after %j, core %s --> %s', (pre, ev, to) => expect(run(...pre, ev).value).toBe(to));
  it('followReady accepts nothing', () => ['followup.done', 'choose', 'confirm.done'].forEach((e) =>
    expect(run(...TO.followReady, e).value).toBe('followReady')));
  it('core events out of order are ignored', () => expect(run('find.done', 'pick.hint').value).toBe('idle'));
});

describe('undo_fill context', () => {
  it('adds a field once', () => expect(run({ type: 'undo_fill', field: 'phone' }, { type: 'undo_fill', field: 'phone' }).context.undone).toEqual(['phone']));
  it('keeps order across fields', () => expect(run({ type: 'undo_fill', field: 'phone' }, { type: 'undo_fill', field: 'email' }).context.undone).toEqual(['phone', 'email']));
  it('ignores an undo without a field', () => expect(run({ type: 'undo_fill' }).context.undone).toEqual([]));
  it('does not move the state', () => expect(run(...TO.prefilled, { type: 'undo_fill', field: 'phone' }).value).toBe('prefilled'));
});
