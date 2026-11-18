// The pull file in the core's shape. Synthetic rows only.
import { describe, it, expect } from 'vitest';
import { pullToJobs } from '../src/live/pull';

describe('pull to jobs', () => {
  it('names the firm, place and text, and turns age into a date', () => {
    const out = pullToJobs({ fetched: '2030-01-10T08:00:00+00:00', roles: [
      { co: 'acme', ats: 'ashby', title: 'Engineer', loc: 'Berlin', remote: true, age: 3, url: 'https://jobs.example.test/1', desc: 'Build it.' },
      { co: 'beta', title: 'Lead', url: 'https://jobs.example.test/2' },
      { co: 'gone', title: 'No link' },
      { co: 'neg', title: 'x', age: -1, url: 'https://jobs.example.test/3' },
    ] }).trim().split('\n').map((l) => JSON.parse(l));
    expect(out).toEqual([
      { url: 'https://jobs.example.test/1', source: 'pull:ashby', company: 'acme', title: 'Engineer', location: 'Berlin', description: 'Build it.', remote: true, posted_at: '2030-01-07' },
      { url: 'https://jobs.example.test/2', source: 'pull:board', company: 'beta', title: 'Lead', location: '', description: '', remote: null, posted_at: '' },
      { url: 'https://jobs.example.test/3', source: 'pull:board', company: 'neg', title: 'x', location: '', description: '', remote: null, posted_at: '' },
    ]);
  });
  it('without a fetch time no date is made up', () => {
    expect(JSON.parse(pullToJobs({ roles: [{ url: 'https://jobs.example.test/1', age: 2 }] })).posted_at).toBe('');
    expect(pullToJobs({})).toBe('\n');
  });
});
