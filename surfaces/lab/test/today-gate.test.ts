// Today confirm gate: a yes typed before the question showed never answers it.
import { describe, it, expect } from 'vitest';
import { hold, SETTLE_MS, HELD } from '../src/today/gate';

describe('confirm gate', () => {
  it('settles for 600 ms', () => expect(SETTLE_MS).toBe(600));
  it('holds y and Enter pressed before or just after the question showed', () => {
    for (const t of ['y', '<Enter>']) {
      expect(hold(t, 900, 1000)).toBe(true);
      expect(hold(t, 1000, 1000)).toBe(true);
      expect(hold(t, 1599, 1000)).toBe(true);
    }
  });
  it('lets a settled yes through', () => {
    expect(hold('y', 1600, 1000)).toBe(false);
    expect(hold('<Enter>', 5000, 1000)).toBe(false);
  });
  it('never holds without a question, or keys that do not say yes', () => {
    expect(hold('y', 0, null)).toBe(false);
    expect(hold('<Enter>', 0, null)).toBe(false);
    for (const t of ['n', '<Esc>', 'j', 'Y', 'u']) expect(hold(t, 1000, 1000)).toBe(false);
  });
  it('takes a custom settle time', () => {
    expect(hold('y', 1050, 1000, 100)).toBe(true);
    expect(hold('y', 1100, 1000, 100)).toBe(false);
  });
  it('says what happened', () => expect(HELD).toBe('Held: that key was pressed before the question showed. Read it, then press y or Enter again.'));
});
