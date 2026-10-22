// Edge cases for src/live (synthetic data only). Each case pins one rule so a changed rule fails a test.
import { describe, it, expect } from 'vitest';
import { packVersion, parsePack, parseFields, splitTitle, canonUrl } from '../src/live/packs';
import { regionOf, workplaceOf, roleOf, seniorityOf, dayOf, fromPipeline, fromIndex, dedupe, markPast, filter, rank, type Posting } from '../src/live/search';
import { parseClaims, pickClaims, cvChoices, draftPack } from '../src/live/draft';
import { postingIdOf, applyUrl } from '../src/live/run';

const one = (o: object) => fromIndex(JSON.stringify(o));

describe('packs edges', () => {
  it('version is read from the PACK-v prefix only', () => expect(packVersion('PACK-old-PACK-v9.md')).toBe(1));
  it('fields: label spacing and only the last star', () => {
    expect(parseFields(['- **Q** : A'])[0].label).toBe('Q');
    expect(parseFields(['- Name *: x'])[0]).toMatchObject({ label: 'Name', required: true });
    expect(parseFields(['- A*B*: x'])[0].label).toBe('A*B');
    expect(parseFields(['x - Q: A'])).toEqual([]);
  });
  it('title split edges', () => {
    expect(splitTitle(': Eng', null)).toEqual({ firm: ':', role: 'Eng' });
    expect(splitTitle('Acme : Eng', null)).toEqual({ firm: 'Acme', role: 'Eng' });
    expect(splitTitle('A:: Eng', null)).toEqual({ firm: 'A', role: 'Eng' });
    expect(splitTitle('Zetaco Eng', 'https://jobs.ashbyhq.com/zeta/1')).toEqual({ firm: 'Zeta', role: 'co Eng' });
    for (const t of ['A: Eng  - v5', 'A: Eng -  v5', 'A: Eng:v2', 'A: Eng  (draft', 'A: Eng  — x']) expect(splitTitle(t, null).role).toBe('Eng');
  });
  it('link: a Link/Posting line at the start of a head line wins over earlier URLs', () => {
    const a = '# A: B\nOld Link https://jobs.ashbyhq.com/a/0\n**Link:** https://jobs.ashbyhq.com/a/1\n';
    expect(parsePack('d', 'f', a, []).url).toBe('https://jobs.ashbyhq.com/a/1');
    const b = '# A: B\nx https://jobs.ashbyhq.com/a/0\n- Link: https://jobs.ashbyhq.com/a/1\n';
    expect(parsePack('d', 'f', b, []).url).toBe('https://jobs.ashbyhq.com/a/1');
  });
  it('CV: first pdf on a CV or Resume line; lines without one are skipped', () => {
    const md = '# A: B\nsee `notes.pdf`\nCV: none yet\n**Resume:** `cv.pdf`\n';
    expect(parsePack('d', 'f', md, ['cv.pdf']).cv).toEqual({ name: 'cv.pdf', found: true });
  });
  it('canon edges', () => {
    expect(canonUrl(' bad ')).toBe('bad');
    expect(canonUrl('https://a.test/x//')).toBe('https://a.test/x');
  });
});

describe('search edges', () => {
  it('region', () => {
    expect(regionOf('Berlin', 'SE')).toBe('SE'); expect(regionOf('Stockholm', 'EU')).toBe('EU');
    expect(regionOf('Remote first')).toBe('other'); expect(regionOf('Fully remote')).toBe('other'); expect(regionOf(' Remote ')).toBeNull();
    expect(regionOf('Remote, US')).toBe('US'); expect(regionOf('NY')).toBe('US');
  });
  it('workplace, role, seniority', () => {
    expect(workplaceOf('Stockholm', 'remote')).toBe('remote');
    expect(roleOf('ForwardDeployed Engineer')).toBe('fde'); expect(roleOf('Solution Engineer')).toBe('fde');
    expect(seniorityOf('Jr Developer')).toBe('junior');
  });
  it('dates', () => {
    expect(dayOf(['2030-01-01'])).toBeNull(); expect(dayOf('x2030-01-01')).toBeNull(); expect(dayOf('2030-01-1x')).toBeNull();
  });
  it('pipeline: null entries skipped, location kept, trace region used', () => {
    const r = fromPipeline([null, { posting_id: 'q', url: 'https://q.test/1', firm: 'q', title: 't', location: 'Remote' }], [{ posting_id: 'q', region: 'SE' }]);
    expect(r).toHaveLength(1); expect(r[0]).toMatchObject({ location: 'Remote', region: 'SE' });
  });
  it('index: URL must start with http(s); region, fit, past, workplace and location rules', () => {
    expect(one({ url: 'x https://a.test/1' })).toEqual([]);
    expect(one({ url: 'http://a.test/1' })).toHaveLength(1);
    expect(one({ url: 'https://a.test/1', region: 'SE', location: 'Berlin' })[0].region).toBe('SE');
    expect(one({ url: 'https://a.test/1', fit_score: 1 })[0].fit).toBe(1);
    expect(one({ url: 'https://a.test/1', prior_application: true })[0].past).toBeNull();
    expect(one({ url: 'https://a.test/1' })[0]).toMatchObject({ workplace: 'onsite', location: '' });
  });
  it('dedupe: winner keeps its date; closed and open precedence', () => {
    const [a] = dedupe([...one({ url: 'https://k.test/1', posted_at: '2030-01-01' }), ...fromPipeline([{ posting_id: 'k', url: 'https://k.test/1', published_at: '2030-01-05' }], [{ posting_id: 'k', score: 0.5 }])]);
    expect(a.posted).toBe('2030-01-05');
    expect(dedupe([...one({ url: 'https://k.test/1', status: 'closed' }), ...one({ url: 'https://k.test/1', status: 'open' })])[0].status).toBe('closed');
    expect(dedupe([...one({ url: 'https://k.test/1', status: 'open' }), ...one({ url: 'https://k.test/1' })])[0].status).toBe('open');
  });
  it('past by firm + title: normalised, no false matches', () => {
    const rows = [...one({ url: 'https://k.test/1', company: 'Beta', title: 'Eng' }), ...one({ url: 'https://k.test/2', company: 'Acme', title: 'Lead Eng' })];
    expect(markPast(rows, [{ url: null, firm: 'Acme', title: 'Eng', kind: 'applied' }]).map((r) => r.past)).toEqual([null, null]);
    expect(markPast(rows, [{ url: null, firm: 'Ac-me', title: 'Lead-Eng', kind: 'applied' }]).map((r) => r.past)).toEqual([null, 'applied']);
  });
  const base = (o: Partial<Posting>): Posting => ({ url: 'u', key: 'k', firm: 'f', title: 't', location: 'l', region: 'SE', workplace: 'onsite', posted: null, fit: null, fitBy: null, gates: null, role: 'other', seniority: 'mid', sources: [], status: 'open', past: null, pack: null, ...o });
  it('fit floor 0 still drops unscored; unscored rank below any score', () => {
    expect(filter([base({})], { minFit: 0 }, '2030-01-01')).toEqual([]);
    expect(rank([base({ key: 'a' }), base({ key: 'b', fit: 0.5 })]).map((r) => r.key)).toEqual(['b', 'a']);
    expect(rank([base({ key: 'a' }), base({ key: 'b', fit: -0.5 })]).map((r) => r.key)).toEqual(['b', 'a']);
  });
});

describe('draft and run edges', () => {
  const T = (rows: string[]) => `| # | Claim | In | Evidence 2026 |\n|---|---|---|1-2|\n${rows.join('\n')}\n`;
  it('claims table rules', () => {
    const md = `${T(['  | 1 | indented | all | https://e.test/1 |', '| 3 | short | https://e.test/3 |',
      '| 4 | four cells | all | https://e.test/4 |', '| x- | dash end | all | https://e.test/5 |', '| -x | dash start | all | https://e.test/6 |', '| 7 | http | all | http://e.test/7 |',
      'text | 2 | not a row | all | https://e.test/2 |'])}| 9 | second table | all | https://e.test/9 |\n`;
    expect(parseClaims(md).map((c) => c.n)).toEqual(['1', '4', 'x-', '-x', '7']);
  });
  it('pick: word at the very start counts; ties keep table order', () => {
    expect(pickClaims([{ n: 'a', claim: 'Other thing', evidence: '1' }, { n: 'b', claim: 'Rust parser', evidence: '1' }], 'rust', 1).map((c) => c.n)).toEqual(['b']);
    const many = Array.from({ length: 12 }, (_, i) => ({ n: String(i), claim: 'same', evidence: '1' }));
    expect(pickClaims(many, 'none', 3).map((c) => c.n)).toEqual(['0', '1', '2']);
  });
  it('CV order puts the firm file first whatever the name', () => expect(cvChoices(['cv-a.pdf', 'cv-zeta.pdf'], 'Zeta')).toEqual(['cv-zeta.pdf', 'cv-a.pdf']));
  it('draft: exact text, and claims picked from the posting text too', () => {
    const claims = [...Array.from({ length: 7 }, (_, i) => ({ n: String(i), claim: `claim ${i}`, evidence: '1' })), { n: 'z', claim: 'zebra work', evidence: '1' }];
    const md = draftPack({ firm: 'A', title: 'Eng', url: 'u', posted: null, text: 'zebra', today: 't', claims, cvs: ['c.pdf'], basis: [{ label: 'L', value: 'v', required: false, his: false }], basisFrom: 'b' });
    expect(md).toBe([
      '# A: Eng: DRAFT v0', '', '**Status:** Draft only, made in the lab on t. Not submitted. Not reviewed.', '**Link:** u', '**CV:** `c.pdf` (SI or AI wording: your call)', '',
      '## Note to hiring team (paste-ready)', '[HE WRITES IT] from the claims below; nothing is drafted for you.', '',
      '## Claims to use (verbatim from CLAIMS.md, each with its evidence)', '- #0 claim 0 (evidence: 1)', '- #1 claim 1 (evidence: 1)', '- #2 claim 2 (evidence: 1)',
      '- #3 claim 3 (evidence: 1)', '- #4 claim 4 (evidence: 1)', '- #z zebra work (evidence: 1)', '',
      '## Form fields (* = required; copied from b)', '- L: v', ''].join('\n'));
  });
  it('run ids and apply URL edges', () => {
    expect(postingIdOf({ firm: 'A  B', key: 'k' } as Posting).startsWith('a-b-')).toBe(true);
    expect(applyUrl('see https://x.test/1')).toBeNull(); expect(applyUrl('http://x.test/1')).toBe('http://x.test/1');
  });
});
