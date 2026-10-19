import { describe, it, expect, beforeAll } from 'vitest';
import type { CoreEvent } from '../src/contract';

import { ACTIONS, action } from '../src/actions';
import { parseStream } from '../src/contract';
import { selectView } from '../src/view';
import { RAW } from './fixture';

// Parsed in beforeAll, not at module load, so a throwing parser fails tests (a mutant kill).
let ev: CoreEvent[] = [];
beforeAll(() => { ev = parseStream(RAW); });
const at = (t: number) => ev.filter((e) => e.t <= t);

describe('user actions (the only thing the lab sends)', () => {
  it('exactly six actions', () => expect(ACTIONS).toEqual(['choose', 'approve_answer', 'show_field', 'undo_fill', 'confirm_submitted', 'not_yet']));
  it('choose', () => expect(action.choose('run-0007', 'j1')).toEqual({ action: 'choose', run_id: 'run-0007', step: 'pick', id: 'j1' }));
  it('approve_answer', () => expect(action.approve_answer('run-0007', 'incident')).toEqual({ action: 'approve_answer', run_id: 'run-0007', step: 'pack', answer_id: 'incident' }));
  it('show_field', () => expect(action.show_field('run-0007', 'start_date')).toEqual({ action: 'show_field', run_id: 'run-0007', step: 'apply', field: 'start_date' }));
  it('undo_fill', () => expect(action.undo_fill('run-0007', 'phone')).toEqual({ action: 'undo_fill', run_id: 'run-0007', step: 'apply', field: 'phone' }));
  it('confirm_submitted', () => expect(action.confirm_submitted('run-0007')).toEqual({ action: 'confirm_submitted', run_id: 'run-0007', step: 'confirm' }));
  it('not_yet', () => expect(action.not_yet('run-0007')).toEqual({ action: 'not_yet', run_id: 'run-0007', step: 'confirm' }));
  it('undo_fill marks the field undone without changing the core stream', () => {
    const before = JSON.stringify(ev);
    const v = selectView(at(16.0), [action.undo_fill('run-0007', 'phone')]);
    expect(v.fields.phone.by).toBe('undone');
    expect(JSON.stringify(ev)).toBe(before);
  });
  it('undo_fill cannot undo an escalated (S2) field', () => {
    const v = selectView(at(17.4), [action.undo_fill('run-0007', 'work_permit')]);
    expect(v.fields.work_permit.by).toBe('s2esc');
  });
  it('choose before the core answers only shows "sent"', () => expect(selectView(at(2.3), [action.choose('run-0007', 'j1')]).state).toBe('chosenSent'));
  it('confirm_submitted before core confirms only shows "sent"', () => expect(selectView(at(22.4), [action.confirm_submitted('run-0007')]).state).toBe('confirmSent'));
  it('not_yet keeps waiting on you', () => expect(selectView(at(22.4), [action.not_yet('run-0007')]).state).toBe('confirmWaits'));
});
