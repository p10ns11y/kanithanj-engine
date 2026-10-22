// Packs edge rules pinned for mutation testing: synthetic markdown only.
import { describe, it, expect } from 'vitest';
import { packVersion, pickPackFile, parsePack, parseFields, splitTitle } from '../src/live/packs';

describe('pack file names', () => {
  it('multi-digit versions, .md at the end only, digits only', () => {
    expect(packVersion('PACK-v12-a.md')).toBe(12);
    expect(pickPackFile(['PACK-v9.md', 'PACK-v12.md'])).toBe('PACK-v12.md');
    expect(packVersion('PACK.md.bak')).toBeNull();
    expect(packVersion('PACK-vx.md')).toBe(1);
  });
  it('same version: later name wins regardless of order, duplicates are stable', () => {
    expect(pickPackFile(['PACK-v2-b.md', 'PACK-v2-b.md', 'PACK-v2-a.md'])).toBe('PACK-v2-b.md');
  });
});

describe('parsePack details', () => {
  const md = '# Acme: Eng\n**Link:** https://jobs.ashbyhq.com/acme/1\n\n##   Note to team  \nHi.\n## Form fields\n- **Name** : Test  \n- Site: a\n';
  it('section heads are trimmed; preamble lines are not a note; field values trimmed', () => {
    const p = parsePack('d', 'f', md, []);
    expect(p.note).toBe('Hi.');
    expect(p.fields[0]).toEqual({ label: 'Name', value: 'Test', required: false, his: false });
  });
  it('a body before any section is not read as a section', () => {
    expect(parsePack('d', 'f', 'note words\n# X: Y\n', []).note).toBe('');
  });
  it('title line trims and stops at end of line', () => {
    expect(parsePack('d', 'f', '# Acme: Eng  \nnext\n', []).title).toBe('Acme: Eng');
  });
  it('cv without a name is never found, even if the folder has files', () => {
    expect(parsePack('d', 'f', '# X: Y\n', ['null']).cv.found).toBe(false);
  });
  it('field line must end the line', () => {
    expect(parseFields(['- A: b\n'])[0]?.value ?? null).toBe('b');
  });
});

describe('splitTitle tails', () => {
  it('strips version, draft and dash tails with single spaces, and trims', () => {
    expect(splitTitle('Acme: Eng - v2', null).role).toBe('Eng');
    expect(splitTitle('Acme: Eng (draft)', null).role).toBe('Eng');
    expect(splitTitle('Acme: Eng — notes', null).role).toBe('Eng');
    expect(splitTitle('Acme: Eng   :v3', null).role).toBe('Eng');
  });
  it('no URL: firm from the colon, never a placeholder', () => {
    expect(splitTitle('Acme: Eng', null)).toEqual({ firm: 'Acme', role: 'Eng' });
    expect(splitTitle('acme Eng', 'https://jobs.ashbyhq.com/acme/1')).toEqual({ firm: 'acme', role: 'Eng' });
    expect(splitTitle('Beta Eng', 'https://jobs.ashbyhq.com/')).toEqual({ firm: 'Beta', role: 'Eng' });
  });
});
