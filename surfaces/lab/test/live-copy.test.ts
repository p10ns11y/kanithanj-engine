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

// Exact text and notes, so each rule's edges are pinned (mutation tests).
describe('copyable edges', () => {
  const c = copyable;
  it('whole-line notes: trimmed, anchored, parens and brackets', () => {
    expect(c('  (ab)  ')).toEqual({ text: '', notes: ['(ab)'] });
    expect(c('(ab)')).toEqual({ text: '', notes: ['(ab)'] });
    expect(c('[ab]')).toEqual({ text: '', notes: ['[ab]'] });
    expect(c('[ab]  ')).toEqual({ text: '', notes: ['[ab]'] });
    expect(c('[a] [b]')).toEqual({ text: '', notes: ['[a] [b]'] });
    expect(c('(ab) rest')).toEqual({ text: '(ab) rest', notes: [] });
    expect(c('xpending')).toEqual({ text: 'xpending', notes: [] });
    expect(c('  Pending: y')).toEqual({ text: '', notes: ['Pending: y'] });
  });
  it('inline brackets: start, middle, glued', () => {
    expect(c('[ab] rest')).toEqual({ text: 'rest', notes: ['[ab]'] });
    expect(c('[ab]x')).toEqual({ text: 'x', notes: ['[ab]'] });
    expect(c('Ok [TODO him] then.')).toEqual({ text: 'Ok then.', notes: ['[TODO him]'] });
  });
  it('inline operator parentheticals', () => {
    expect(c('abc(check me) d')).toEqual({ text: 'abc d', notes: ['(check me)'] });
    expect(c('(check) d')).toEqual({ text: 'd', notes: ['(check)'] });
    expect(c('x (check it).')).toEqual({ text: 'x.', notes: ['(check it)'] });
    expect(c('x (honest)  .')).toEqual({ text: 'x.', notes: ['(honest)'] });
    expect(c('x (leave blank)')).toEqual({ text: 'x', notes: ['(leave blank)'] });
    expect(c('x (leave it blank)').text).toBe('x');
    expect(c('x (commit to it)').text).toBe('x');
    expect(c('x (commits to it)').text).toBe('x');
    expect(c('cv.pdf (same base CV as the other pack)')).toEqual({ text: 'cv.pdf', notes: ['(same base CV as the other pack)'] });
    expect(c('Yes (team of three)').text).toBe('Yes (team of three)');
  });
  it('spacing and blank lines are kept as written', () => {
    expect(c('a , b').text).toBe('a , b');
    expect(c('Go x').text).toBe('Go x');
    expect(c('x\n  y').text).toBe('x\n  y');
    expect(c('a  \nb').text).toBe('a\nb');
    expect(c('a\n\n\n\nb').text).toBe('a\n\nb');
    expect(c('a\n\n(check)\n\nb')).toEqual({ text: 'a\n\nb', notes: ['(check)'] });
  });
});
