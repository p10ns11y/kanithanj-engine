// Applications list: packs plus started runs, newest run per job. Synthetic data only.
import { describe, it, expect } from 'vitest';
import { runState, latestRun, applicationsOf, startedJobs, type RunState } from '../src/live/applications';
import { hash } from '../src/live/run';
import type { Pack } from '../src/live/packs';

const pack = (id: string, url: string | null, fields = 0): Pack =>
  ({ id, dir: id, file: 'PACK.md', title: '', firm: `Firm ${id}`, role: `Role ${id}`, url, cv: { name: null, found: false }, note: '', fields: Array(fields).fill({ label: 'x', value: 'y', required: false, his: false }) }) as unknown as Pack;
const st = (s: Partial<RunState>): RunState => ({ started: true, opened: false, sent: false, sentOn: null, due: null, ...s });

describe('run state', () => {
  it('reads started, sent and the follow-up date from the last events', () => {
    expect(runState([])).toEqual({ started: false, opened: false, sent: false, sentOn: null, due: null });
    expect(runState([{ step: 'pack', status: 'done' }])).toEqual({ started: true, opened: false, sent: false, sentOn: null, due: null });
    expect(runState([{ step: 'apply', status: 'needs_user' }])).toEqual({ started: true, opened: true, sent: false, sentOn: null, due: null });
    expect(runState([{ step: 'confirm', status: 'done' }, { step: 'followup', data: { due: '2030-01-08' } }])).toEqual({ started: true, opened: false, sent: true, sentOn: null, due: '2030-01-08' });
    expect(runState([{ step: 'confirm', status: 'done', ts: '2030-01-03T10:00:00Z' }]).sentOn).toBe('2030-01-03');
    expect(runState([{ step: 'confirm', status: 'needs_user', ts: '2030-01-03T10:00:00Z' }]).sentOn).toBeNull();
    expect(runState([{ step: 'confirm', status: 'done', ts: 7 }]).sentOn).toBeNull();
    expect(runState([{ step: 'confirm', status: 'done' }, { step: 'confirm', status: 'waiting' }])).toEqual({ started: true, opened: false, sent: false, sentOn: null, due: null });
    expect(runState([null, { step: 'followup', data: {} }])).toEqual({ started: true, opened: false, sent: false, sentOn: null, due: null });
  });
});

describe('latest run', () => {
  const k = 'jobs.example.test/1', h = hash(k);
  it('picks the newest day for this posting only', () => {
    const files = [`run-live-2030-01-02-${h}.jsonl`, `run-live-2030-01-05-${h}.jsonl`, `run-live-2030-01-09-${hash('other')}.jsonl`, `run-live-2030-01-07-${h}.txt`, `x-2030-01-08-${h}.jsonl`];
    expect(latestRun(files, k)).toBe(`run-live-2030-01-05-${h}`);
  });
  it('is null when he never started it', () => expect(latestRun([`run-live-2030-01-02-${hash('other')}.jsonl`], k)).toBeNull());
});

describe('started jobs', () => {
  const job = { url: 'https://jobs.example.test/new', firm: 'Northwind', role: 'Engineer' };
  const events = () => [{ step: 'pack', status: 'done' }];
  it('lists a newly started run that is not in the search index', () => {
    const files = ['run-live-2030-01-02-abc.jsonl'];
    const rows = applicationsOf([], startedJobs(files, (run) => (run.endsWith('-abc') ? job : null), events), () => null);
    expect(rows.map((r) => [r.firm, r.role, r.state.started])).toEqual([['Northwind', 'Engineer', true]]);
  });
  it('keeps the newest day and skips a run with no saved posting', () => {
    const files = ['run-live-2030-01-02-abc.jsonl', 'run-live-2030-01-09-abc.jsonl', 'run-live-2030-01-03-zzz.jsonl'];
    const seen: string[] = [];
    startedJobs(files, (run) => { seen.push(run); return run.endsWith('-abc') ? job : null; }, events);
    expect(seen.sort()).toEqual(['run-live-2030-01-03-zzz', 'run-live-2030-01-09-abc']);
  });
});

describe('applications', () => {
  it('lists packs and runs once per job, run state on the pack, names from the job list', () => {
    const rows = applicationsOf(
      [pack('a', 'https://jobs.example.test/a', 3), pack('b', null)],
      [{ url: 'https://jobs.example.test/a?utm=x', firm: 'A Co', role: 'Eng', state: st({ sent: true, due: '2030-01-09' }) },
        { url: 'https://jobs.example.test/c', firm: 'C Co', role: 'Lead', state: st({}) }],
      (u) => (u.endsWith('/a') ? { firm: 'Alpha Systems', role: 'Senior Eng' } : null));
    expect(rows.map((r) => [r.firm, r.role, r.pack?.id ?? null, r.state.sent, r.state.due])).toEqual([
      ['Firm b', 'Role b', 'b', false, null],
      ['C Co', 'Lead', null, false, null],
      ['Alpha Systems', 'Senior Eng', 'a', true, '2030-01-09'],
    ]);
  });
  it('puts what is still to send first, then sent by soonest follow-up', () => {
    const rows = applicationsOf([], [
      { url: 'https://jobs.example.test/1', firm: '1', role: '', state: st({ sent: true, due: '2030-02-01' }) },
      { url: 'https://jobs.example.test/2', firm: '2', role: '', state: st({ sent: true, due: '2030-01-01' }) },
      { url: 'https://jobs.example.test/3', firm: '3', role: '', state: st({ sent: true }) },
      { url: 'https://jobs.example.test/4', firm: '4', role: '', state: st({}) },
    ]);
    expect(rows.map((r) => r.firm)).toEqual(['4', '2', '1', '3']);
  });
  it('keeps pack names when the job list does not know the link', () => {
    expect(applicationsOf([pack('a', 'https://jobs.example.test/a')], [])[0]).toMatchObject({ firm: 'Firm a', role: 'Role a', state: { started: false, opened: false, sent: false, sentOn: null, due: null } });
  });
});
