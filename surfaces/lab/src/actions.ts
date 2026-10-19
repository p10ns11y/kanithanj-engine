// The six user actions the lab may send back to core. Nothing else leaves a view.
export const ACTIONS = ['choose', 'approve_answer', 'show_field', 'undo_fill', 'confirm_submitted', 'not_yet'] as const;
export type ActionName = (typeof ACTIONS)[number];
export interface UserAction { action: ActionName; run_id: string; step: string; id?: string; answer_id?: string; field?: string }

export const action = {
  choose: (run_id: string, id: string): UserAction => ({ action: 'choose', run_id, step: 'pick', id }),
  approve_answer: (run_id: string, answer_id: string): UserAction => ({ action: 'approve_answer', run_id, step: 'pack', answer_id }),
  show_field: (run_id: string, field: string): UserAction => ({ action: 'show_field', run_id, step: 'apply', field }),
  undo_fill: (run_id: string, field: string): UserAction => ({ action: 'undo_fill', run_id, step: 'apply', field }),
  confirm_submitted: (run_id: string): UserAction => ({ action: 'confirm_submitted', run_id, step: 'confirm' }),
  not_yet: (run_id: string): UserAction => ({ action: 'not_yet', run_id, step: 'confirm' }),
};
