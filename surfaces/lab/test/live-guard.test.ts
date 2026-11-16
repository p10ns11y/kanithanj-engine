// The local bridge answers only its own pages (no data needed).
import { describe, it, expect } from 'vitest';
import { allowed, jobLines } from '../src/live/guard';

describe('request guard', () => {
  it('lets the bridge’s own pages in, with or without an Origin', () => {
    for (const host of ['127.0.0.1:4180', 'localhost:4180', '[::1]:4180']) {
      expect(allowed(host, undefined, 4180)).toBe(true);
      expect(allowed(host, `http://${host}`, 4180)).toBe(true);
    }
  });
  it('refuses another site’s page, even one that points its own name here', () => {
    expect(allowed('127.0.0.1:4180', 'https://evil.test', 4180)).toBe(false);
    expect(allowed('127.0.0.1:4180', 'http://localhost:4180', 4180)).toBe(false);
    expect(allowed('127.0.0.1:4180', 'null', 4180)).toBe(false);
    expect(allowed('127.0.0.1:4180', '', 4180)).toBe(false);
    expect(allowed('evil.test:4180', undefined, 4180)).toBe(false);
    expect(allowed('evil.test:4180', 'http://evil.test:4180', 4180)).toBe(false);
    expect(allowed('x127.0.0.1:4180', undefined, 4180)).toBe(false);
    expect(allowed('127.0.0.1:4180.evil.test', undefined, 4180)).toBe(false);
    expect(allowed('127.0.0.1:41800', undefined, 41800)).toBe(true);
    expect(allowed('127.0.0.1:418000', undefined, 418000)).toBe(false);
  });
  it('refuses a missing host, a host with no port, and another port', () => {
    expect(allowed(undefined, undefined, 4180)).toBe(false);
    expect(allowed('', undefined, 4180)).toBe(false);
    expect(allowed('127.0.0.1', undefined, 4180)).toBe(false);
    expect(allowed('127.0.0.1:', undefined, 4180)).toBe(false);
    expect(allowed('127.0.0.1:4181', undefined, 4180)).toBe(false);
  });
});

describe('jobs file', () => {
  it('counts lines that are a job with a web address field', () => {
    expect(jobLines('{"url":"https://a.test/1"}\n{"apply_url":"https://a.test/2"}\r\n{"link":"https://a.test/3"}\n')).toBe(3);
    expect(jobLines('{"url":"https://a.test/1"}')).toBe(1);
  });
  it('skips everything else', () => {
    expect(jobLines('')).toBe(0);
    expect(jobLines('not json\n{"title":"no address"}\n{"url":7}\nnull\n[1]\n"x"\n{"url":null,"link":"https://a.test"}')).toBe(1);
    expect(jobLines('{"url":null,"apply_url":null}')).toBe(0);
  });
});
