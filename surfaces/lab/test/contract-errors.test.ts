// Contract parser branches. All parsing happens inside `it`, so a throwing parser fails a test
// instead of failing file collection (which Stryker's vitest runner does not count as a kill).
import { describe, it, expect } from 'vitest';
import { parseEvent, parseStream, SYSTEMS } from '../src/contract';
import { LINES, RAW } from './fixture';

const KEYS = ['t', 'run_id', 'step', 'status', 'system', 'si_used', 'confidence', 'model', 'escalated_from', 'cache', 'data'];

describe('parseEvent', () => {
  it('accepts every fixture line and returns it unchanged', () => LINES.forEach((l) => expect(parseEvent(l)).toEqual(l)));
  it.each(KEYS)('throws when %s is missing', (k) => {
    const o: any = { ...LINES[0] }; delete o[k];
    expect(() => parseEvent(o)).toThrowError(new Error(`event missing ${k}`));
  });
  it('a null value still counts as present', () => expect(parseEvent({ ...LINES[0], model: null }).model).toBeNull());
  it.each(SYSTEMS)('accepts system %s', (s) => expect(parseEvent({ ...LINES[0], system: s }).system).toBe(s));
  it.each(['llm', 'S1', '', 'ai'])('rejects system %j', (s) =>
    expect(() => parseEvent({ ...LINES[0], system: s })).toThrowError(new Error(`bad system ${s}`)));
  it('checks fields before system', () => {
    const o: any = { ...LINES[0], system: 'llm' }; delete o.cache;
    expect(() => parseEvent(o)).toThrowError('event missing cache');
  });
});

describe('parseStream', () => {
  it('parses the fixture line by line', () => expect(parseStream(RAW)).toEqual(LINES));
  it('skips blank and whitespace-only lines', () => expect(parseStream(`\n\n${RAW}\n   \n\t\n`)).toEqual(LINES));
  it('empty input gives no events', () => { expect(parseStream('')).toEqual([]); expect(parseStream('\n \n')).toEqual([]); });
  it('one line without newline', () => expect(parseStream(JSON.stringify(LINES[0]))).toEqual([LINES[0]]));
  it('rejects malformed JSON', () => expect(() => parseStream('{nope')).toThrow(SyntaxError));
  it('one bad line fails the stream', () =>
    expect(() => parseStream(`${RAW}\n${JSON.stringify({ ...LINES[0], system: 'llm' })}`)).toThrowError('bad system llm'));
});
