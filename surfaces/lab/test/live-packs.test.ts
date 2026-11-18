// Live packs: synthetic pack markdown only (no personal data).
import { describe, it, expect } from 'vitest';
import { packVersion, pickPackFile, parsePack, parseFields, splitTitle, canonUrl, dedupePacks } from '../src/live/packs';

const MD = `# Acme: Senior Engineer – Widgets: v3, audited 1 Jan 2030

**Status:** Draft only.
**Link:** https://jobs.ashbyhq.com/acme/0000-1111 (open)
**CV:** \`cv-test.pdf\` (made 1 Jan). The old file is kept as \`cv-old.pdf\`.

## Optional note to hiring team (paste-ready)
Hello Acme,
I build widgets.

## Form fields (* = required)
- Name*: Test Person
- Phone*: **[HE FILLS IN]**
- Salary: leave to him to fill
- not a field line
- Website: https://example.test/a: b

## Reference note (not a form field)
- Ignored: yes
`;

describe('pack files', () => {
  it('versions: PACK.md is v1, PACK-vN is N, others none', () => {
    expect(packVersion('PACK.md')).toBe(1);
    expect(packVersion('PACK-v4-2030-01-01-x.md')).toBe(4);
    expect(packVersion('PACK-v12.md')).toBe(12);
    expect(packVersion('README.md')).toBeNull();
    expect(packVersion('PACK.txt')).toBeNull();
    expect(packVersion('OLDPACK.md')).toBeNull();
  });
  it('picks the highest version, never a nested path', () => {
    expect(pickPackFile(['PACK.md', 'PACK-v3-a.md', 'PACK-v10-b.md', 'README.md'])).toBe('PACK-v10-b.md');
    expect(pickPackFile(['PACK-v2-a.md', 'PACK-v2-b.md'])).toBe('PACK-v2-b.md');
    expect(pickPackFile(['PACK-v2-b.md', 'PACK-v2-a.md'])).toBe('PACK-v2-b.md');
    expect(pickPackFile(['superseded/PACK-v9.md', 'PACK.md'])).toBe('PACK.md');
    expect(pickPackFile(['notes.md'])).toBeNull();
  });
});

describe('parsePack', () => {
  const P = () => parsePack('2030-01-01-acme', 'PACK-v3.md', MD, ['PACK-v3.md', 'cv-test.pdf']);
  it('title, firm, role, url', () => {
    const p = P();
    expect(p).toMatchObject({ id: '2030-01-01-acme', dir: '2030-01-01-acme', file: 'PACK-v3.md', firm: 'Acme', role: 'Senior Engineer – Widgets', url: 'https://jobs.ashbyhq.com/acme/0000-1111' });
    expect(p.title).toBe('Acme: Senior Engineer – Widgets: v3, audited 1 Jan 2030');
  });
  it('cv named on the CV line and found in the folder', () => {
    const p = P();
    expect(p.cv).toEqual({ name: 'cv-test.pdf', found: true });
    expect(parsePack('d', 'f', MD, []).cv).toEqual({ name: 'cv-test.pdf', found: false });
    expect(parsePack('d', 'f', '# X: Y\n', []).cv).toEqual({ name: null, found: false });
  });
  it('note is the first note section, not the reference note', () => expect(P().note).toBe('Hello Acme,\nI build widgets.'));
  it('fields with required and his marks', () => {
    const p = P();
    expect(p.fields).toEqual([
      { label: 'Name', value: 'Test Person', required: true, his: false },
      { label: 'Phone', value: '[HE FILLS IN]', required: true, his: true },
      { label: 'Salary', value: 'leave to him to fill', required: false, his: true },
      { label: 'Website', value: 'https://example.test/a: b', required: false, his: false },
    ]);
  });
  it('ATS answers sections count; no URL gives null; title falls back to dir', () => {
    const p = P();
    const q = parsePack('dir-x', 'PACK.md', '## ATS answers\n- Location: Earth\n## Other\n- Skip: me', []);
    expect(q.fields).toEqual([{ label: 'Location', value: 'Earth', required: false, his: false }]);
    expect(q.url).toBeNull(); expect(q.title).toBe('dir-x'); expect(q.note).toBe('');
  });
  it('a Posting line in the head wins over later URLs; else first ATS URL anywhere', () => {
    const p = P();
    expect(parsePack('d', 'f', '# A: B\n- Posting: https://jobs.lever.co/a/1 x\n\n## X\nhttps://jobs.ashbyhq.com/a/2', []).url).toBe('https://jobs.lever.co/a/1');
    expect(parsePack('d', 'f', '# A: B\n- Link: https://example.test/x\n\n## X\nsee https://job-boards.greenhouse.io/a/jobs/3.', []).url).toBe('https://job-boards.greenhouse.io/a/jobs/3.');
    expect(parsePack('d', 'f', '# A: B\nhttps://boards.greenhouse.io/b/jobs/4 and https://jobs.eu.lever.co/c/5', []).url).toBe('https://boards.greenhouse.io/b/jobs/4');
    expect(parsePack('d', 'f', '# A: B\nhttps://acme.teamtailor.com/jobs/6-x', []).url).toBe('https://acme.teamtailor.com/jobs/6-x');
  });
  it('fields skip non-dash lines and trim bold', () => {
    const p = P();
    expect(parseFields(['  - **Q***: **A**', 'Q: A', '-Q: A'])).toEqual([{ label: 'Q', value: 'A', required: true, his: false }]);
    expect(parseFields(['- Consent*: **[HIS DECISION]**'])[0].his).toBe(true);
    expect(parseFields(['- Pay: leave it to him'])[0].his).toBe(true);
  });
});

describe('splitTitle', () => {
  it('firm from the URL org when the title starts with it', () =>
    expect(splitTitle('Zeta MTS SDK (Town) — v4 ready (note, 10:16)', 'https://jobs.ashbyhq.com/zeta/1')).toEqual({ firm: 'Zeta', role: 'MTS SDK (Town)' }));
  it('firm before the colon otherwise; tails dropped', () => {
    expect(splitTitle('Beta Co: Lead (City, on-site): pack #5, DRAFT v0.', null)).toEqual({ firm: 'Beta Co', role: 'Lead (City, on-site)' });
    expect(splitTitle('Gamma: Engineer: v2', null)).toEqual({ firm: 'Gamma', role: 'Engineer' });
    expect(splitTitle('Delta: Engineer (draft, not submitted)', null)).toEqual({ firm: 'Delta', role: 'Engineer' });
    expect(splitTitle('Eps: Eng — fallback-ready', null)).toEqual({ firm: 'Eps', role: 'Eng' });
    expect(splitTitle('Eta: Eng - v5 x', null)).toEqual({ firm: 'Eta', role: 'Eng' });
  });
  it('no colon: first word; empty role falls back to the title', () => {
    // the link's slug is the firm's first word: the words up to the colon still belong to the firm
    expect(splitTitle('Marigold Systems: Senior Platform Engineer: v1', 'https://jobs.ashbyhq.com/marigold/1')).toEqual({ firm: 'Marigold Systems', role: 'Senior Platform Engineer' });
    expect(splitTitle('Brightline Robotics: Senior Full-stack Engineer, Fleet: DRAFT v0', 'https://jobs.ashbyhq.com/brightline/1')).toEqual({ firm: 'Brightline Robotics', role: 'Senior Full-stack Engineer, Fleet' });
    expect(splitTitle('Acme Co & Sons: Eng', 'https://jobs.ashbyhq.com/acme/1')).toEqual({ firm: 'Acme Co & Sons', role: 'Eng' });
    // more than three words, or punctuation, before the colon: only the slug is the firm
    expect(splitTitle('Acme one two three four: Eng', 'https://jobs.ashbyhq.com/acme/1')).toEqual({ firm: 'Acme', role: 'one two three four: Eng' });
    expect(splitTitle('Acme: Eng', 'https://jobs.ashbyhq.com/acme/1')).toEqual({ firm: 'Acme', role: 'Eng' });
    expect(splitTitle('Solo', null)).toEqual({ firm: 'Solo', role: 'Solo' });
    expect(splitTitle('Two words', null)).toEqual({ firm: 'Two', role: 'words' });
    expect(splitTitle('Other: Eng', 'https://jobs.ashbyhq.com/zz/1')).toEqual({ firm: 'Other', role: 'Eng' });
  });
});

describe('canonUrl and dedupe', () => {
  it('https, lower host, no slash, hash or tracking; job keys kept', () => {
    expect(canonUrl(' http://Jobs.Example.TEST/a/b/?utm=1#x ')).toBe('https://jobs.example.test/a/b');
    expect(canonUrl('https://x.test/jobs/search?q=1&gh_jid=42')).toBe('https://x.test/jobs/search?gh_jid=42');
    expect(canonUrl('https://x.test/j?jid=7&ashby_jid=9')).toBe('https://x.test/j?ashby_jid=9&jid=7');
    expect(canonUrl('https://x.test/job?career_job_req_id=123&utm_source=li&gclid=g')).toBe('https://x.test/job?career_job_req_id=123');
    expect(canonUrl('https://x.test/apply?ref=feed&reqId=5&jobId=55')).toBe('https://x.test/apply?jobId=55&reqId=5');
    expect(canonUrl('not a url')).toBe('not a url');
  });
  const mk = (dir: string, firm: string, url: string | null) => ({ id: dir, dir, file: 'PACK.md', title: firm, firm, role: 'r', url, cv: { name: null, found: false }, note: '', fields: [] });
  it('newest folder wins per posting; packs without URL kept by id; firm filter', () => {
    const ps = [mk('2030-01-02-a', 'Acme', 'https://j.test/1'), mk('2030-01-01-a', 'Acme', 'https://j.test/1/'), mk('2030-01-01-b', 'Beta', null), mk('2030-01-03-c', 'Gamma', 'https://j.test/3')];
    expect(dedupePacks(ps).map((p) => p.dir)).toEqual(['2030-01-02-a', '2030-01-01-b', '2030-01-03-c']);
    expect(dedupePacks(ps, ['ACME', 'gam']).map((p) => p.dir)).toEqual(['2030-01-02-a', '2030-01-03-c']);
    // a pack he just drafted shows whatever the firm filter says; the filter still hides the rest
    expect(dedupePacks(ps, ['gam'], ['2030-01-01-b']).map((p) => p.dir)).toEqual(['2030-01-01-b', '2030-01-03-c']);
    expect(dedupePacks(ps, [], ['2030-01-01-b']).map((p) => p.dir)).toEqual(dedupePacks(ps).map((p) => p.dir));
  });
});
