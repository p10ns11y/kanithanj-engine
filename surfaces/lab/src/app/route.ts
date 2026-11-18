// One app, one address bar. The part after # names the place, so a reload, a bookmark and the back button all land
// where the person was. Today and the two fact lists are screens the core owns; the route only asks for them.
export type Route =
  | { name: 'today' } | { name: 'find' } | { name: 'applications' } | { name: 'start' } | { name: 'activity' }
  | { name: 'facts'; all: boolean } | { name: 'apply'; url: string };
export type CoreScreen = 'today' | 'queue' | 'profile';

export function parseRoute(hash: string): Route {
  const [path, query = ''] = hash.replace(/^#\/?/, '').split('?');
  if (path === 'find' || path === 'applications' || path === 'start' || path === 'activity') return { name: path };
  if (path === 'facts') return { name: 'facts', all: false };
  if (path === 'facts/all') return { name: 'facts', all: true };
  if (path === 'apply') {
    const url = new URLSearchParams(query).get('job') ?? '';
    return webUrl(url) ? { name: 'apply', url } : { name: 'applications' };
  }
  return { name: 'today' };
}

export function hashOf(r: Route): string {
  if (r.name === 'facts') return r.all ? '#/facts/all' : '#/facts';
  if (r.name === 'apply') return `#/apply?job=${encodeURIComponent(r.url)}`;
  return `#/${r.name}`;
}

// The core screen a route shows, or null for places the core's view does not own (find, applications, apply, start).
export function screenOf(r: Route): CoreScreen | null {
  if (r.name === 'today') return 'today';
  if (r.name === 'facts') return r.all ? 'profile' : 'queue';
  return null;
}
export const routeOfScreen = (s: CoreScreen): Route => (s === 'today' ? { name: 'today' } : { name: 'facts', all: s === 'profile' });
// The view keys that ask the core for a screen.
export const GOTO: Record<CoreScreen, string> = { today: 'gt', queue: 'gq', profile: 'gp' };
// The navigation tab a route lights up.
export const tabOf = (r: Route): 'today' | 'find' | 'applications' | 'facts' | 'activity' =>
  r.name === 'apply' ? 'applications' : r.name === 'start' ? 'today' : r.name;

// A link out of the app must be a web address. Job rows come from files, so anything else (javascript:, data:) is
// dropped rather than put in a link.
export const webUrl = (u: unknown): string | null => (typeof u === 'string' && /^https?:\/\/[^\s]+$/i.test(u) ? u : null);
