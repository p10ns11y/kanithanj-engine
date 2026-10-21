// SI character: table lookup from the flow state only.
import { describe, it, expect, beforeAll } from 'vitest';
import { CHARACTER, CHAR_STATES, RIVE_INDEX, characterOf } from '../src/character';
import { flow } from '../src/flow';
import { parseStream, type CoreEvent } from '../src/contract';
import { action } from '../src/actions';
import { screen } from '../src/screen';
import { RAW } from './fixture';

let ev: CoreEvent[] = [];
beforeAll(() => { ev = parseStream(RAW); });
const at = (t: number) => ev.filter((e) => e.t <= t);

describe('character table', () => {
  it('covers every flow state', () => expect(Object.keys(CHARACTER).sort()).toEqual(Object.keys(flow.config.states!).sort()));
  it('uses only the six states, and all of them', () => expect([...new Set(Object.values(CHARACTER))].sort()).toEqual([...CHAR_STATES].sort()));
  it.each(Object.entries(CHARACTER))('%s -> %s', (s, c) => expect(characterOf(s)).toBe(c));
  it('unknown state falls back to idle', () => expect(characterOf('nope')).toBe('idle'));
  it('Rive indices match si-character.riv', () => expect(RIVE_INDEX).toEqual({ idle: 0, listening: 1, thinking: 2, working: 3, needs_user: 4, done: 5 }));
});

describe('character over the fixture', () => {
  it.each([[0, 'idle'], [0.4, 'working'], [2.3, 'needs_user'], [4.4, 'thinking'], [13.4, 'needs_user'], [22.4, 'needs_user'], [28, 'done']])(
    't=%s -> %s', (t, c) => expect(screen(at(t as number), []).character).toBe(c));
  it('after a tap and before the core answers: listening', () =>
    expect(screen(at(2.3), [action.choose('run-0007', 'j1')]).character).toBe('listening'));
});
