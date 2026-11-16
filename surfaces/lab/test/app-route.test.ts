// One app, one address: routes in and out, the core screen each one asks for (no data needed).
import { describe, it, expect } from 'vitest';
import { parseRoute, hashOf, screenOf, routeOfScreen, tabOf, webUrl, GOTO, type Route } from '../src/app/route';

const JOB = 'https://jobs.example.test/1?gh_jid=7&x=a%20b';
const ALL: Route[] = [{ name: 'today' }, { name: 'find' }, { name: 'applications' }, { name: 'start' }, { name: 'facts', all: false }, { name: 'facts', all: true }, { name: 'apply', url: JOB }];

describe('routes', () => {
  it('every route survives a round trip through the address bar', () => { for (const r of ALL) expect(parseRoute(hashOf(r))).toEqual(r); });
  it('hashes are exact', () => expect(ALL.map(hashOf)).toEqual(['#/today', '#/find', '#/applications', '#/start', '#/facts', '#/facts/all', `#/apply?job=${encodeURIComponent(JOB)}`]));
  it('reads hashes with or without the leading slash', () => {
    expect(parseRoute('#find')).toEqual({ name: 'find' });
    expect(parseRoute('#/find')).toEqual({ name: 'find' });
    expect(parseRoute('#/facts?x=1')).toEqual({ name: 'facts', all: false });
  });
  it('anything unknown is Today', () => { for (const h of ['', '#', '#/', '#/nope', '#/today/x', '#/facts/other', 'x#/find']) expect(parseRoute(h)).toEqual({ name: 'today' }); });
  it('apply needs a web address, else the applications list', () => {
    for (const h of ['#/apply', '#/apply?job=', '#/apply?job=javascript%3Aalert(1)', '#/apply?other=https%3A%2F%2Fa.test']) expect(parseRoute(h)).toEqual({ name: 'applications' });
    expect(parseRoute('#/apply?job=http%3A%2F%2Fa.test%2F1')).toEqual({ name: 'apply', url: 'http://a.test/1' });
  });
  it('core screens: Today, facts to check, all facts; the rest are not the core’s', () => {
    expect(ALL.map(screenOf)).toEqual(['today', null, null, null, 'queue', 'profile', null]);
    expect((['today', 'queue', 'profile'] as const).map(routeOfScreen)).toEqual([{ name: 'today' }, { name: 'facts', all: false }, { name: 'facts', all: true }]);
    expect(GOTO).toEqual({ today: 'gt', queue: 'gq', profile: 'gp' });
  });
  it('each route lights one tab', () => expect(ALL.map(tabOf)).toEqual(['today', 'find', 'applications', 'today', 'facts', 'facts', 'applications']));
  it('only web addresses become links', () => {
    expect(webUrl('https://a.test/x')).toBe('https://a.test/x');
    expect(webUrl('HTTP://A.TEST')).toBe('HTTP://A.TEST');
    for (const u of ['javascript:alert(1)', 'data:text/html,x', 'ftp://a.test', ' https://a.test', 'https://a.test/ x', 'https://', 'xhttps://a.test', '', null, undefined, 7, {}]) expect(webUrl(u)).toBeNull();
  });
});
