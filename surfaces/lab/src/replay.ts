// Playback controls for the replay page. Pure: the page keeps the clock; this records a tap.
import type { CoreEvent } from './contract';
import { action, type UserAction } from './actions';

export const timelineLine = (shown: number) =>
  shown === 0 ? 'The timeline is this run from the start.' : 'The timeline is this run, one step at a time.';

export interface Playback {
  clock: number;
  shown: number;
  paused: boolean;
  stopped: boolean;
  acts: UserAction[];
  actT: number[];
}

export const blankPlayback = (): Playback => ({ clock: 0, shown: 0, paused: false, stopped: false, acts: [], actT: [] });

// Pause holds the clock. Stop ends it. Undo drops the last tap. Choose records the tapped job, never the first row.
export function applyControl(p: Playback, name: string, id: string | undefined, events: CoreEvent[], run: string): Playback {
  if (name === 'pause') return { ...p, paused: true };
  if (name === 'stop') return { ...p, paused: true, stopped: true };
  if (name === 'undo') return { ...p, paused: true, acts: p.acts.slice(0, -1), actT: p.actT.slice(0, -1) };
  if (p.stopped) return p;
  const ev = events.slice(0, p.shown);
  let a: UserAction | null = null;
  if (name === 'choose') {
    if (!id) return p;
    a = action.choose(run, id);
  } else if (name === 'approve_answer') {
    const answer = ev.at(-1)?.data?.answer_id;
    if (typeof answer !== 'string') return p;
    a = action.approve_answer(run, answer);
  } else if (name === 'show_field') {
    const field = ev.at(-1)?.data?.field;
    if (typeof field !== 'string') return p;
    a = action.show_field(run, field);
  } else if (name === 'confirm_submitted') a = action.confirm_submitted(run);
  else return p;
  return { ...p, paused: false, acts: [...p.acts, a], actT: [...p.actT, p.clock] };
}
