// Thin client of the core's screens: key tokens and taps out, the core's words in (synthetic data only).
import { describe, it, expect } from 'vitest';
import { token, forward, onRow, tap, typed, filterKeys, fixCommand, said, question, type View } from '../src/today/today';

const V: View = { screen: 'today', cursor: 0, mode: 'normal', pending: '', query: '', open: false, why: false, message: null };

describe('key tokens', () => {
  it('maps browser keys to CCM tokens and drops the rest', () => {
    expect(token({ key: 'j' })).toBe('j');
    expect(token({ key: 'G' })).toBe('G');
    expect(token({ key: 'Enter' })).toBe('<Enter>');
    expect(token({ key: 'Escape' })).toBe('<Esc>');
    expect(token({ key: 'Backspace' })).toBe('<BS>');
    expect(token({ key: 'ArrowDown' })).toBe('<Down>');
    expect(token({ key: 'ArrowUp' })).toBe('<Up>');
    expect(token({ key: 'Tab' })).toBe('<Tab>');
    expect(token({ key: ' ' })).toBe('<Space>');
    expect(token({ key: '<' })).toBe('<lt>');
    expect(token({ key: 'r', ctrlKey: true })).toBe('<C-r>');
    expect(token({ key: 'R', ctrlKey: true })).toBe('<C-r>');
    expect(token({ key: 'Enter', ctrlKey: true })).toBeNull();
    expect(token({ key: 'r', metaKey: true })).toBeNull();
    expect(token({ key: 'r', altKey: true })).toBeNull();
    expect(token({ key: 'Shift' })).toBeNull();
    expect(token({ key: 'F5' })).toBeNull();
  });
});

describe('keys and taps', () => {
  it('typing stays in its text box, Tab always moves focus, Enter and Space press the focused button', () => {
    for (const key of ['j', 'y', 'Enter', ' ', 'Escape', 'Tab']) expect(forward({ key }, 'text')).toBeNull();
    for (const t of ['page', 'control'] as const) expect(forward({ key: 'Tab' }, t)).toBeNull();
    expect(forward({ key: 'Enter' }, 'control')).toBeNull();
    expect(forward({ key: ' ' }, 'control')).toBeNull();
    expect(forward({ key: 'Enter' }, 'page')).toBe('<Enter>');
    expect(forward({ key: ' ' }, 'page')).toBe('<Space>');
    expect(forward({ key: 'y' }, 'control')).toBe('y');
    expect(forward({ key: 'Escape' }, 'control')).toBe('<Esc>');
    expect(forward({ key: 'r', ctrlKey: true }, 'page')).toBe('<C-r>');
    expect(forward({ key: 'r', metaKey: true }, 'page')).toBeNull();
  });
  it('a tap on a row moves the cursor there and presses the key in one request', () => {
    expect(onRow(0, '<Enter>')).toBe('1G<Enter>');
    expect(onRow(11, 'n')).toBe('12Gn');
  });
  it('a tap first leaves whatever was being typed by keyboard', () => {
    expect(tap({ mode: 'normal', pending: '' }, '3Gy')).toBe('3Gy');
    expect(tap({ mode: 'search', pending: '' }, '3Gy')).toBe('<Esc>3Gy');
    expect(tap({ mode: 'cmdline', pending: 'fix x ' }, 'gq')).toBe('<Esc>gq');
    expect(tap({ mode: 'normal', pending: 'g' }, 'gq')).toBe('<Esc>gq');
  });
  it('filter text becomes key tokens; empty text clears the filter', () => {
    expect(typed('a<b')).toBe('a<lt>b');
    expect(typed('a<<')).toBe('a<lt><lt>');
    expect(typed('one\r\ntwo\n\nthree')).toBe('one two three');
    expect(filterKeys('  rust <3 ')).toBe('/rust <lt>3<Enter>');
    expect(filterKeys('')).toBe('/<Esc>');
    expect(filterKeys('   ')).toBe('/<Esc>');
  });
  it('the fix command is one line', () => {
    expect(fixCommand('cv:1:statement', '  Team  Lead\n 2019 ')).toBe(':fix cv:1:statement Team Lead 2019');
    expect(fixCommand('a', 'b')).toBe(':fix a b');
  });
  it('says the plain notice, else the message, and nothing while a question waits', () => {
    expect(said(V)).toBeNull();
    expect(said({ ...V, message: 'counts work only on moves' })).toEqual({ text: 'counts work only on moves', undo: false });
    expect(said({ ...V, message: 'claim_verify: x verified · u undoes', notice: { text: 'Confirmed “Rust”.', undo: true } })).toEqual({ text: 'Confirmed “Rust”.', undo: true });
    expect(said({ ...V, notice: null, message: 'm' })).toEqual({ text: 'm', undo: false });
    expect(said({ ...V, message: 'm', notice: { text: 'n', undo: true }, readback: { prompt: 'p', source: 'keys' } })).toBeNull();
  });
  it('asks in the plain question when the core sent one', () => {
    expect(question(V)).toBeNull();
    expect(question({ ...V, readback: null })).toBeNull();
    expect(question({ ...V, readback: { prompt: 'Reject x? · y or Enter: yes', source: 'keys' } })).toBe('Reject x? · y or Enter: yes');
    expect(question({ ...V, readback: { prompt: 'Reject x?', question: 'Mark “Rust” as not true?', source: 'keys' } })).toBe('Mark “Rust” as not true?');
  });
});
