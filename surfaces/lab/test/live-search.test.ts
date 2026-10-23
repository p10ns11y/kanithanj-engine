// Display helper only; the search rules are tested in the core (crates/app/tests/search.rs).
import { it, expect } from 'vitest';
import { ageDays } from '../src/live/search';

it('age in days, null when undated', () => {
  expect(ageDays('2030-01-01', '2030-01-11')).toBe(10);
  expect(ageDays(null, '2030-01-11')).toBeNull();
});
