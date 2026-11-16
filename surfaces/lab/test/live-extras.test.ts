// Extras: off loads nothing; a failed load leaves the page alone (no data needed).
import { describe, it, expect, vi } from 'vitest';
import { extra, wants, extraWords, EXTRA_KEYS } from '../src/live/extras';

describe('extras', () => {
  it('are off unless the stored choice is exactly "on"', () => {
    expect(EXTRA_KEYS).toEqual({ agent: 'kanithanj.agent', hints: 'kanithanj.hints' });
    expect(wants('on')).toBe(true);
    for (const v of [null, '', 'off', 'ON', 'yes', 'true']) expect(wants(v)).toBe(false);
  });
  it('off: nothing is loaded and nothing is applied', async () => {
    const load = vi.fn(async () => {}), apply = vi.fn();
    expect(await extra(false, load, apply)).toBe('off');
    expect(load).not.toHaveBeenCalled();
    expect(apply).not.toHaveBeenCalled();
  });
  it('on: loads, then applies', async () => {
    const order: string[] = [];
    expect(await extra(true, async () => { order.push('load'); }, () => { order.push('apply'); })).toBe('on');
    expect(order).toEqual(['load', 'apply']);
  });
  it('a failed load is "unavailable": no throw, and nothing is applied', async () => {
    const apply = vi.fn();
    expect(await extra(true, async () => { throw new Error('chunk missing'); }, apply)).toBe('unavailable');
    expect(await extra(true, () => Promise.reject(new Error('blocked')), apply)).toBe('unavailable');
    expect(apply).not.toHaveBeenCalled();
  });
  it('a failed apply is "unavailable" too', async () =>
    expect(await extra(true, async () => {}, () => { throw new Error('no such element'); })).toBe('unavailable'));
  it('says the state in plain words', () => {
    expect(extraWords('Richer hints', 'on')).toBe('Richer hints: on.');
    expect(extraWords('Richer hints', 'off')).toBe('Richer hints: off.');
    expect(extraWords('SI agent tools', 'unavailable')).toBe('SI agent tools: switched on, but not available in this browser, so the page is unchanged.');
  });
});
