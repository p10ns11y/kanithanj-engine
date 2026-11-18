// Draft pack and live run: synthetic claims and postings only.
import { describe, it, expect } from 'vitest';
import { parseClaims, pickClaims, cvChoices, draftPack, draftDir } from '../src/live/draft';
import { hash, runIdOf, postingIdOf, corePosting, PROFILE, loopCmds, applyUrl, stationsOf } from '../src/live/run';
import type { Posting } from '../src/live/search';

const CLAIMS = `# CLAIMS (synthetic)

| # | Claim (as printed) | In | Evidence | How to verify |
|---|---|---|---|---|
| 0 | Widget repo is public | all | https://example.test/widgets | Open |
| 1 | Shipped 12 widget releases | all | measured 12 releases | count |
| 2 | Likes widgets | all | he says so | — |
| 3 | Rust parser for TypeScript widgets | all | https://example.test/parser | Open |
| bad row |

## Not in the CV

| Item | Status | Why |
|---|---|---|
| 9 | dropped | https://example.test/x | no |
`;

describe('claims', () => {
  it('first table only, header and divider skipped, evidence must be a link or a number', () =>
    expect(parseClaims(CLAIMS)).toEqual([
      { n: '0', claim: 'Widget repo is public', evidence: 'https://example.test/widgets' },
      { n: '1', claim: 'Shipped 12 widget releases', evidence: 'measured 12 releases' },
      { n: '3', claim: 'Rust parser for TypeScript widgets', evidence: 'https://example.test/parser' },
    ]));
  it('pick by shared words, then table order; output keeps table order', () => {
    const c = parseClaims(CLAIMS);
    expect(pickClaims(c, 'TypeScript parser engineer', 2).map((x) => x.n)).toEqual(['0', '3']);
    expect(pickClaims(c, 'nothing shared', 2).map((x) => x.n)).toEqual(['0', '1']);
    expect(pickClaims(c, 'widget releases', 1).map((x) => x.n)).toEqual(['1']);
    expect(pickClaims(c, '').length).toBe(3);
  });
  it('CVs: no superseded, no old, no nested; firm-named first', () => {
    const c = parseClaims(CLAIMS);
    expect(cvChoices(['cv-b.pdf', 'cv-acme-SI.pdf', 'cv-old.pdf', 'superseded/cv-acme.pdf', 'notes.md', 'cv-a.pdf'], 'Acme')).toEqual(['cv-acme-SI.pdf', 'cv-a.pdf', 'cv-b.pdf']);
  });
});

describe('draftPack', () => {
  const MD = () => draftPack({ firm: 'Acme', title: 'Widget Engineer', url: 'https://jobs.ashbyhq.com/acme/1', posted: '2030-01-02', text: 'widget releases', today: '2030-01-05',
    claims: parseClaims(CLAIMS), cvs: ['cv-acme-SI.pdf', 'cv-acme-AI.pdf'],
    basis: [{ label: 'Name', value: 'Test Person', required: true, his: false }, { label: 'Salary', value: '[HE FILLS IN]', required: false, his: true }], basisFrom: 'pack-x' });
  it('has the link, CVs, verbatim claims with evidence, fields with his marks, and no drafted note', () => {
    const md = MD();
    expect(md).toContain('# Acme: Widget Engineer: DRAFT v0');
    expect(md).toContain('**Link:** https://jobs.ashbyhq.com/acme/1 (posted 2030-01-02)');
    expect(md).toContain('**CV:** `cv-acme-SI.pdf` or `cv-acme-AI.pdf` (SI or AI wording: your call)');
    expect(md).toContain('- #1 Shipped 12 widget releases (evidence: measured 12 releases)');
    expect(md).toContain('## Form fields (* = required; copied from pack-x)');
    expect(md).toContain('- Name*: Test Person');
    expect(md).toContain('- Salary: **[HE FILLS IN]**');
    expect(md).toContain('[HE WRITES IT]');
    expect(md).toContain('Not submitted.');
  });
  it('no CV, no date, no claims', () => {
    const m = draftPack({ firm: 'A', title: 'B', url: 'u', posted: null, text: '', today: 't', claims: [], cvs: [], basis: [], basisFrom: 'none' });
    expect(m).toContain('**Link:** u\n'); expect(m).toContain('[NO CV FOUND]'); expect(m).toContain('- none matched');
  });
  it('folder name', () => {
    expect(draftDir('2030-01-05', 'Acme Inc.', 'Senior Widget Engineer (Remote)')).toBe('2030-01-05-acme-inc-senior-widget-engineer-remote');
    expect(draftDir('d', 'A', 'x'.repeat(60))).toBe(`d-a-${'x'.repeat(46)}`);
    expect(draftDir('d', 'A', `${'x'.repeat(45)} y`)).toBe(`d-a-${'x'.repeat(45)}`);
    // two jobs that cut to the same slug get different folders once their links are given
    const a = draftDir('d', 'A', 'x'.repeat(60), 'https://jobs.example.test/1'), b = draftDir('d', 'A', 'x'.repeat(60), 'https://jobs.example.test/2');
    expect(a).not.toBe(b);
    expect(a.startsWith(`d-a-${'x'.repeat(46)}-`)).toBe(true);
  });
});

const P: Posting = { url: 'https://jobs.ashbyhq.com/acme/1', key: 'https://jobs.ashbyhq.com/acme/1', firm: 'Acme Inc.', title: 'Eng', location: 'Stockholm', region: 'SE', workplace: 'onsite', posted: '2030-01-02', fit: 0.7, fitBy: 'pipeline', gates: true, role: 'other', seniority: 'mid', sources: ['index:ats:ashby'], status: 'open', past: null, pack: null };

describe('live run', () => {
  it('hash and ids are deterministic and valid run ids', () => {
    expect(hash('')).toBe((5381).toString(36));
    expect(hash('a')).toBe((((5381 * 33) ^ 97) >>> 0).toString(36));
    expect(hash('ab')).not.toBe(hash('ba'));
    expect(runIdOf(P.key, '2030-01-05')).toMatch(/^run-[0-9a-z-]+$/);
    expect(runIdOf(P.key, '2030-01-05')).toBe(`run-live-2030-01-05-${hash(P.key)}`);
    expect(postingIdOf(P)).toBe(`acme-inc-${hash(P.key)}`);
    expect(postingIdOf({ ...P, firm: '!!' })).toBe(`job-${hash(P.key)}`);
  });
  it('core posting: open, dated, SE country, remote flag, work rights left unknown', () => {
    expect(corePosting(P, 'NOW')).toEqual({ posting_id: postingIdOf(P), url: P.url, firm: 'Acme Inc.', title: 'Eng', source: 'index:ats:ashby', fetched_at: 'NOW', content_hash: '', open: true,
      published_at: '2030-01-02T00:00:00+00:00', location: 'Stockholm', country: 'SE', remote: false, work_permit: 'unknown' });
    expect(corePosting({ ...P, posted: null, region: 'EU', workplace: 'remote', sources: [], status: 'closed' }, 'N')).toMatchObject({ published_at: null, country: null, remote: true, source: 'lab', open: false });
    expect(PROFILE).toEqual({ max_age_days: 3650, daily_cap: 7, max_active_per_firm: 1, reject_window_days: 90 });
  });
  it('loop commands are exactly the R1 loop ones', () => {
    expect(loopCmds.prepare('run-x', 'id', { profile: 'p', postings: 'q' }).map((l) => JSON.parse(l))).toEqual([
      { op: 'cmd', args: ['today', '--run', 'run-x', '--profile', 'p', '--postings', 'q'] },
      { op: 'cmd', args: ['approve', '--run', 'run-x', '--id', 'id'] },
      { op: 'cmd', args: ['prepare', '--run', 'run-x'] }]);
    expect(loopCmds.apply('run-x').map((l) => JSON.parse(l))).toEqual([{ op: 'cmd', args: ['apply', '--run', 'run-x'] }]);
    expect(loopCmds.submitted('run-x').map((l) => JSON.parse(l))).toEqual([{ op: 'cmd', args: ['submitted', '--run', 'run-x', '--followup-days', '5'] }]);
    expect(loopCmds.followups().map((l) => JSON.parse(l))).toEqual([{ op: 'cmd', args: ['followups'] }]);
  });
  it('apply URL is the first line only when it is a URL', () => {
    expect(applyUrl('https://jobs.ashbyhq.com/a/1\nOpen it, fill and submit yourself; kanithanj never submits.\n')).toBe('https://jobs.ashbyhq.com/a/1');
    expect(applyUrl('no pick yet')).toBeNull(); expect(applyUrl(undefined)).toBeNull(); expect(applyUrl('https://a b')).toBeNull();
  });
  it('stations from the last status per step', () => {
    expect(stationsOf([{ step: 'find', status: 'running' }, { step: 'find', status: 'done' }, { step: 'pick', status: 'done' }, { step: 'apply', status: 'needs_user' }, { step: 'confirm', status: 'running' }]))
      .toEqual([{ name: 'find', state: 'done' }, { name: 'pick', state: 'done' }, { name: 'why', state: 'later' }, { name: 'pack', state: 'later' },
        { name: 'apply', state: 'you' }, { name: 'confirm', state: 'running' }, { name: 'followup', state: 'later' }]);
  });
});
