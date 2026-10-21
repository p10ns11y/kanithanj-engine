// SI character (KSP-61): one table from the UI flow state to a character state. The view only looks it up.
import type { FlowState } from './flow';

export const CHAR_STATES = ['idle', 'listening', 'thinking', 'working', 'needs_user', 'done'] as const;
export type CharState = (typeof CHAR_STATES)[number];

// listening = the person acted and the core has not answered yet; needs_user = a wait for the person (raised hand);
// thinking = SI (System 2) at work; working = rules or quick hints at work, or the core between steps.
export const CHARACTER: Record<FlowState, CharState> = {
  idle: 'idle',
  finding: 'working', found: 'working', chosen: 'working', reasoned: 'working', packHinted: 'working', packed: 'working',
  applying: 'working', prefilled: 'working', resolved: 'working', focused: 'working', confirmed: 'working', timed: 'working',
  reasoning: 'thinking', drafting: 'thinking', escalating: 'thinking', writing: 'thinking', followDrafting: 'thinking',
  ranked: 'needs_user', answerWaits: 'needs_user', fieldWaits: 'needs_user', confirmWaits: 'needs_user',
  chosenSent: 'listening', answerSent: 'listening', focusing: 'listening', confirmSent: 'listening',
  followReady: 'done',
};

// Rive view-model number `listenerState` in si-character.riv.
export const RIVE_INDEX: Record<CharState, number> = { idle: 0, listening: 1, thinking: 2, working: 3, needs_user: 4, done: 5 };

export const characterOf = (state: string): CharState => CHARACTER[state as FlowState] ?? 'idle';
