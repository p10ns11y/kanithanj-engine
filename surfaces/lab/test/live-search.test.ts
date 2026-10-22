// Live search: synthetic postings only.
import { describe, it, expect } from 'vitest';
import { regionOf, workplaceOf, roleOf, seniorityOf, dayOf, ageDays, fromPipeline, fromIndex, dedupe, applyChecks, markPast, markPacks, filter, rank, type Posting } from '../src/live/search';

describe('classifiers', () => {
  it('region: given wins, then SE before EU before US, bare remote is null, anything else other', () => {
    expect(regionOf('Berlin', 'US')).toBe('US');
    expect(regionOf('Stockholm, Berlin')).toBe('SE');
    expect(regionOf('Remote (Europe)')).toBe('EU');
    expect(regionOf('Remote - EMEA')).toBe('EU');
    expect(regionOf('New York, NY')).toBe('US');
    expect(regionOf('Remote, USA')).toBe('US');
    expect(regionOf('Remote')).toBeNull();
    expect(regionOf('  ')).toBeNull();
    expect(regionOf('London', 'UK')).toBe('other');
    expect(regionOf('Göteborg')).toBe('SE'); expect(regionOf('Malmo')).toBe('SE');
    expect(regionOf('Oslo')).toBe('EU'); expect(regionOf('Americas')).toBe('US');
  });
  it('workplace: stated value, then hybrid, remote flag or word, else on-site', () => {
    expect(workplaceOf('Remote', 'onsite')).toBe('onsite');
    expect(workplaceOf('x', 'hybrid')).toBe('hybrid');
    expect(workplaceOf('Stockholm (Hybrid)', 'unknown')).toBe('hybrid');
    expect(workplaceOf('Stockholm', true)).toBe('remote');
    expect(workplaceOf('Remote - EU', null)).toBe('remote');
    expect(workplaceOf('Stockholm', false)).toBe('onsite');
  });
  it('role type by title, first rule wins', () => {
    expect(roleOf('Forward Deployed Engineer')).toBe('fde');
    expect(roleOf('Solutions Engineer')).toBe('fde');
    expect(roleOf('Full-Stack Engineer, Platform')).toBe('fullstack');
    expect(roleOf('Fullstack Dev')).toBe('fullstack');
    expect(roleOf('Senior Frontend Engineer')).toBe('frontend');
    expect(roleOf('Design Engineer')).toBe('frontend');
    expect(roleOf('Platform Engineer')).toBe('platform');
    expect(roleOf('MTS, SDK')).toBe('platform');
    expect(roleOf('Site Reliability Engineer')).toBe('platform');
    expect(roleOf('Backend Engineer')).toBe('backend');
    expect(roleOf('Applied Engineer, Agents')).toBe('applied');
    expect(roleOf('ML Engineer')).toBe('applied');
    expect(roleOf('Product Manager')).toBe('other');
  });
  it('seniority by title', () => {
    expect(seniorityOf('Staff Engineer')).toBe('staff');
    expect(seniorityOf('Principal Engineer')).toBe('staff');
    expect(seniorityOf('Engineering Lead')).toBe('lead');
    expect(seniorityOf('Head of Platform')).toBe('lead');
    expect(seniorityOf('Senior Engineer')).toBe('senior');
    expect(seniorityOf('Sr. Engineer')).toBe('senior');
    expect(seniorityOf('Junior Dev')).toBe('junior');
    expect(seniorityOf('Engineering Intern')).toBe('junior');
    expect(seniorityOf('Software Engineer')).toBe('mid');
  });
  it('dates', () => {
    expect(dayOf('2030-01-05T10:00:00Z')).toBe('2030-01-05');
    expect(dayOf('Jan 5')).toBeNull(); expect(dayOf(5)).toBeNull();
    expect(ageDays('2030-01-01', '2030-01-11')).toBe(10);
    expect(ageDays(null, '2030-01-11')).toBeNull();
  });
});

const PIPE = [
  { posting_id: 'a-1', url: 'https://jobs.ashbyhq.com/a/1', firm: 'a', title: 'Senior Full-Stack Engineer', location: 'Stockholm', remote: false, published_at: '2030-01-08T00:00:00+00:00', open: true },
  { posting_id: 'b-1', url: 'https://jobs.ashbyhq.com/b/1', firm: 'b', title: 'Backend Engineer', location: 'Remote', remote: true, published_at: '2029-12-01T00:00:00+00:00', open: false },
  { posting_id: 'c-1', firm: 'c', title: 'no url' },
];
const TR = [{ posting_id: 'a-1', score: 0.8, gates_passed: true, region: 'SE' }, { posting_id: 'b-1', score: 0.5, gates_passed: false, region: null }];
const IDX = [
  JSON.stringify({ url: 'https://jobs.ashbyhq.com/a/1/', company: 'a', title: 'Senior Full-Stack Engineer', location: 'Stockholm HQ', remote: 'hybrid', region: 'SE', posted_at: '2030-01-08', fit_score: 90, source: 'ats:ashby', status: 'open', seniority: 'senior' }),
  JSON.stringify({ url: 'https://boards.greenhouse.io/d/jobs/2', company: 'd', title: 'Platform Engineer', locations: ['Berlin', 'Remote'], posted_date: '2030-01-10', fit_score: 0.6, source: 'ats:greenhouse', seniority: 'principal' }),
  JSON.stringify({ apply_url: 'https://jobs.lever.co/e/3', firm: 'e', title: 'Frontend Engineer', is_remote: true, published_at: null }),
  JSON.stringify({ link: 'https://x.test/f', org: 'f', title: 'Engineer', workplace: 'remote', date: '2030-01-09', also_seen_in: ['hn', 3], prior_application: 'applied before: Engineer' }),
  JSON.stringify({ url: 'https://x.test/g', company: 'g', title: 'Eng', prior_application: 'rejected: Eng', also_seen_in: 'x', seniority: 'mid' }),
  JSON.stringify({ title: 'no url' }), JSON.stringify({ url: 'ftp://x' }), '{bad json', '',
].join('\n');

describe('sources', () => {
  it('pipeline rows join traces; closed when not open; rows without URL skipped', () => {
    const r = fromPipeline(PIPE, TR);
    expect(r.map((x) => x.key)).toEqual(['https://jobs.ashbyhq.com/a/1', 'https://jobs.ashbyhq.com/b/1']);
    expect(r[0]).toMatchObject({ fit: 0.8, fitBy: 'pipeline', gates: true, region: 'SE', workplace: 'onsite', posted: '2030-01-08', role: 'fullstack', seniority: 'senior', sources: ['pipeline'], status: 'unknown', past: null, pack: null });
    expect(r[1]).toMatchObject({ status: 'closed', region: null, workplace: 'remote', gates: false });
    expect(fromPipeline([{ posting_id: 'z', url: 'https://z.test/1', firm: 'z', title: 't' }], [])[0]).toMatchObject({ fit: null, fitBy: null, gates: null, location: '' });
    expect(fromPipeline([{ posting_id: 'z', url: 'https://z.test/1' }], [])[0]).toMatchObject({ firm: '', title: '' });
  });
  it('index lines: tolerant field names, fit scaled, bad lines skipped', () => {
    const r = fromIndex(IDX);
    expect(r.map((x) => x.firm)).toEqual(['a', 'd', 'e', 'f', 'g']);
    expect(r[3]).toMatchObject({ sources: ['index:jobs', 'index:hn'], past: 'applied' });
    expect(r[4]).toMatchObject({ sources: ['index:jobs'], past: 'rejected', seniority: 'mid' });
    expect(r[0].past).toBeNull();
    expect(r[0]).toMatchObject({ fit: 0.9, fitBy: 'index', workplace: 'hybrid', status: 'open', sources: ['index:ats:ashby'] });
    expect(r[1]).toMatchObject({ fit: 0.6, location: 'Berlin, Remote', region: 'EU', posted: '2030-01-10', seniority: 'staff', status: 'unknown' });
    expect(r[2]).toMatchObject({ workplace: 'remote', posted: null, fit: null, fitBy: null, sources: ['index:jobs'], role: 'frontend' });
    expect(r[3]).toMatchObject({ workplace: 'remote', posted: '2030-01-09', title: 'Engineer' });
    expect(fromIndex(JSON.stringify({ url: 'https://q.test/1', location: 5 }))[0]).toMatchObject({ location: '', firm: '', title: '' });
  });
});

describe('dedupe and marks', () => {
  const all = () => dedupe([...fromPipeline(PIPE, TR), ...fromIndex(IDX)]);
  it('one row per URL; pipeline fit wins; sources merged; open from the index', () => {
    const rows = all();
    expect(rows.length).toBe(6);
    expect(rows[0]).toMatchObject({ fit: 0.8, fitBy: 'pipeline', sources: ['pipeline', 'index:ats:ashby'], status: 'open' });
  });
  it('index fit beats no fit; closed wins; posted filled from the other row', () => {
    const rows = all();
    const [x] = dedupe([...fromIndex(JSON.stringify({ url: 'https://k.test/1', title: 'A' })), ...fromIndex(JSON.stringify({ url: 'https://k.test/1', title: 'B', fit_score: 50, status: 'closed', posted_at: '2030-01-01' }))]);
    expect(x).toMatchObject({ title: 'B', fit: 0.5, status: 'closed', posted: '2030-01-01' });
    const [y] = dedupe([...fromIndex(JSON.stringify({ url: 'https://k.test/1', title: 'A', posted_at: '2030-01-02' })), ...fromIndex(JSON.stringify({ url: 'https://k.test/1', title: 'B' }))]);
    expect(y).toMatchObject({ title: 'A', posted: '2030-01-02', status: 'unknown' });
    const [z] = dedupe([...fromIndex(JSON.stringify({ url: 'https://k.test/1', title: 'A' })), ...fromIndex(JSON.stringify({ url: 'https://k.test/1', title: 'B', posted_at: '2030-01-03' }))]);
    expect(z.posted).toBe('2030-01-03');
    const [p1] = dedupe([...fromIndex(JSON.stringify({ url: 'https://k.test/1', prior_application: 'rejected' })), ...fromIndex(JSON.stringify({ url: 'https://k.test/1', prior_application: 'applied' }))]);
    expect(p1.past).toBe('rejected');
    const [p2] = dedupe([...fromIndex(JSON.stringify({ url: 'https://k.test/1', prior_application: 'applied' })), ...fromIndex(JSON.stringify({ url: 'https://k.test/1', prior_application: 'rejected' }))]);
    expect(p2.past).toBe('rejected');
    const [p3] = dedupe([...fromIndex(JSON.stringify({ url: 'https://k.test/1' })), ...fromIndex(JSON.stringify({ url: 'https://k.test/1', prior_application: 'applied' }))]);
    expect(p3.past).toBe('applied');
  });
  it('checks replace status and fill a missing date', () => {
    const rows = all();
    const c = applyChecks(rows, [{ url: 'https://jobs.lever.co/e/3', status: 'closed', posted_date: '2030-01-04' }, { url: 'https://boards.greenhouse.io/d/jobs/2', status: 'open', posted_date: '2029-01-01' }]);
    expect(c.find((r) => r.firm === 'e')).toMatchObject({ status: 'closed', posted: '2030-01-04' });
    expect(c.find((r) => r.firm === 'd')).toMatchObject({ status: 'open', posted: '2030-01-10' });
    expect(c.find((r) => r.firm === 'f')!.status).toBe('unknown');
  });
  it('past marks by URL, then firm + title; rejected wins', () => {
    const rows = all();
    const m = markPast(rows, [
      { url: 'https://jobs.ashbyhq.com/a/1?utm=x', firm: 'a', title: 'x', kind: 'applied' },
      { url: 'https://jobs.ashbyhq.com/a/1', firm: 'a', title: 'x', kind: 'rejected' },
      { url: 'https://jobs.ashbyhq.com/a/1', firm: 'a', title: 'x', kind: 'applied' },
      { url: null, firm: 'D', title: 'Platform-Engineer', kind: 'applied' },
    ]);
    expect(m.map((r) => r.past)).toEqual(['rejected', null, 'applied', null, 'applied', 'rejected']);
  });
  it('pack marks by URL', () => {
    const rows = all();
    const m = markPacks(rows, [{ id: 'p1', url: 'https://jobs.ashbyhq.com/a/1#x' }, { id: 'p2', url: null }]);
    expect(m.map((r) => r.pack)).toEqual(['p1', null, null, null, null, null]);
  });
});

describe('filter and rank', () => {
  const base = (o: Partial<Posting>): Posting => ({ url: 'u', key: 'k', firm: 'f', title: 't', location: 'l', region: 'SE', workplace: 'onsite', posted: '2030-01-10', fit: 0.5, fitBy: 'pipeline', gates: true, role: 'fullstack', seniority: 'senior', sources: [], status: 'open', past: null, pack: null, ...o });
  const T = '2030-01-11';
  it('closed always dropped; past hidden unless asked', () => {
    expect(filter([base({ status: 'closed' })], {}, T)).toEqual([]);
    expect(filter([base({ past: 'applied' })], {}, T)).toEqual([]);
    expect(filter([base({ past: 'rejected' })], { showPast: true }, T).length).toBe(1);
  });
  it('text, region, workplace, role, seniority', () => {
    const r = base({ firm: 'Acme', title: 'Eng', location: 'Paris', region: 'EU', workplace: 'remote', role: 'fde', seniority: 'lead' });
    expect(filter([r], { q: ' acme ' }, T).length).toBe(1);
    expect(filter([r], { q: 'paris' }, T).length).toBe(1);
    expect(filter([r], { q: 'zeta' }, T).length).toBe(0);
    expect(filter([r], { q: '  ' }, T).length).toBe(1);
    expect(filter([r], { region: ['EU'] }, T).length).toBe(1);
    expect(filter([r], { region: ['SE'] }, T).length).toBe(0);
    expect(filter([base({ region: null })], { region: ['SE'] }, T).length).toBe(0);
    expect(filter([r], { region: [] }, T).length).toBe(1);
    expect(filter([r], { workplace: ['remote'] }, T).length).toBe(1);
    expect(filter([r], { workplace: ['onsite'] }, T).length).toBe(0);
    expect(filter([r], { role: ['fde'] }, T).length).toBe(1);
    expect(filter([r], { role: ['backend'] }, T).length).toBe(0);
    expect(filter([r], { seniority: ['lead'] }, T).length).toBe(1);
    expect(filter([r], { seniority: ['mid'] }, T).length).toBe(0);
  });
  it('freshness: max age inclusive, undated only when kept', () => {
    expect(filter([base({ posted: '2030-01-01' })], { maxAge: 10 }, T).length).toBe(1);
    expect(filter([base({ posted: '2029-12-31' })], { maxAge: 10 }, T).length).toBe(0);
    expect(filter([base({ posted: null })], { maxAge: 10 }, T).length).toBe(0);
    expect(filter([base({ posted: null })], { maxAge: 10, keepUndated: true }, T).length).toBe(1);
    expect(filter([base({ posted: null })], { maxAge: null }, T).length).toBe(1);
  });
  it('fit floor: inclusive, unscored dropped', () => {
    expect(filter([base({ fit: 0.6 })], { minFit: 0.6 }, T).length).toBe(1);
    expect(filter([base({ fit: 0.59 })], { minFit: 0.6 }, T).length).toBe(0);
    expect(filter([base({ fit: null })], { minFit: 0.6 }, T).length).toBe(0);
    expect(filter([base({ fit: null })], { minFit: null }, T).length).toBe(1);
  });
  it('rank: pack first, fit, newer, firm, title, key', () => {
    const rows = [
      base({ key: '1', fit: null }), base({ key: '2', fit: 0.9 }), base({ key: '3', fit: 0.1, pack: 'p' }),
      base({ key: '4', fit: 0.5, posted: '2030-01-01' }), base({ key: '5', fit: 0.5, posted: null }), base({ key: '6', fit: 0.5, firm: 'a' }),
      base({ key: '7', fit: 0.5, firm: 'a', title: 's' }), base({ key: '9', fit: 0.5, firm: 'a', title: 's' }), base({ key: '8', fit: 0.5, firm: 'a', title: 's' }),
      base({ key: '0', fit: 0 }),
    ];
    expect(rank(rows).map((r) => r.key)).toEqual(['3', '2', '7', '8', '9', '6', '4', '5', '0', '1']);
    expect(rows[0].key).toBe('1');
  });
});
