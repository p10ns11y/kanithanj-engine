// Copy values: synthetic strings only.
import { describe, it, expect } from 'vitest';
import { copyable } from '../src/live/copy';
import { parseFields } from '../src/live/packs';

describe('copyable', () => {
  it('drops a Pending line and keeps it as a note', () => {
    const c = copyable('Hello,\nI build widgets.\n\nPending his confirmation (not in the note): "x" on y.');
    expect(c.text).toBe('Hello,\nI build widgets.');
    expect(c.notes).toEqual(['Pending his confirmation (not in the note): "x" on y.']);
  });
  it('drops a line wholly in parentheses or brackets', () => {
    const c = copyable('Para one.\n\n(Check before use: dates must match.)\n[OPERATOR: swap later]');
    expect(c.text).toBe('Para one.');
    expect(c.notes).toHaveLength(2);
  });
  it('strips operator parentheticals and bracketed notes inline, keeps plain ones', () => {
    expect(copyable('https://example.test/in/x (click once to verify; the automated check was blocked)')).toEqual({ text: 'https://example.test/in/x', notes: ['(click once to verify; the automated check was blocked)'] });
    expect(copyable('"Open to it." (honest, commits to nothing)').text).toBe('"Open to it."');
    expect(copyable('Ok [TODO him] then.').text).toBe('Ok then.');
    expect(copyable('Stockholm, Sweden (CET/CEST).')).toEqual({ text: 'Stockholm, Sweden (CET/CEST).', notes: [] });
    expect(copyable('Yes (citizen)').text).toBe('Yes (citizen)');
  });
  it('plain values pass through', () => expect(copyable('Test Person')).toEqual({ text: 'Test Person', notes: [] }));
});

describe('his fields', () => {
  it('"he must fill himself" is his, so it gets no Copy button', () => {
    expect(parseFields(['- Salary: the one field he must fill himself (range).'])[0].his).toBe(true);
  });
});
