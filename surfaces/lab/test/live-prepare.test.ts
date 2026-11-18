// Prepare fails out loud: synthetic responses only.
import { describe, it, expect } from 'vitest';
import { prepareProblem } from '../src/live/prepare';

const pack = { dir: '2030-01-01-acme', file: 'PACK.md' };
const url = 'https://jobs.example.test/1';

describe('prepare problems', () => {
  it('a run means no problem', () => expect(prepareProblem({ run: 'run-1' }, url, pack)).toBeNull());
  it('a pack with no link says where to add it', () => {
    expect(prepareProblem({ error: 'not in index' }, null, pack)).toBe('This application has no link to its job post. Add a “**Link:** https://…” line to 2030-01-01-acme/PACK.md, then try again.');
    expect(prepareProblem({ error: 'not in index' }, '', pack)).toContain('no link to its job post');
  });
  it('a row with no link', () => expect(prepareProblem(null, null, null)).toBe('This job has no link to its job post, so it cannot be started.'));
  it('a link the index does not know', () =>
    expect(prepareProblem({ error: 'not in index' }, url, pack)).toBe('This job is not in your list any more, so it cannot be started. It may have closed.'));
  it('any other failure', () => {
    expect(prepareProblem({ error: 'core exited' }, url, null)).toBe('Could not start this one (core exited). Nothing was started.');
    expect(prepareProblem({}, url, null)).toBe('Could not start this one (no answer came back). Nothing was started.');
    expect(prepareProblem(null, url, null)).toBe('Could not start this one (no answer came back). Nothing was started.');
    expect(prepareProblem({ run: '' }, url, null)).toBe('Could not start this one (no answer came back). Nothing was started.');
    expect(prepareProblem({ run: 7 }, url, null)).toBe('Could not start this one (no answer came back). Nothing was started.');
  });
});
