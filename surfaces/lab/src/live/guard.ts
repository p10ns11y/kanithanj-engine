// Request guard for the local bridge. The bridge listens on 127.0.0.1 only, but any web page open in the same
// browser can still send requests to that address. Two rules keep them out: the Host header must be this bridge
// (a page that points its own name at 127.0.0.1 fails here), and a request that says where it came from (Origin)
// must have come from the bridge's own pages. Pure: the bridge passes the headers in.
const LOCAL = /^(?:127\.0\.0\.1|localhost|\[::1\]):(\d{1,5})$/;

export function allowed(host: string | undefined, origin: string | undefined, port: number): boolean {
  const m = LOCAL.exec(host ?? '');
  if (!m || Number(m[1]) !== port) return false;
  return origin === undefined || origin === `http://${host}`;
}

// A jobs file is one JSON object per line, each with a web address. Returns how many lines are usable.
export function jobLines(text: string): number {
  let n = 0;
  for (const l of text.split(/\r?\n/)) {
    try { const j = JSON.parse(l); if (typeof (j?.url ?? j?.apply_url ?? j?.link) === 'string') n++; } catch { /* not a job line */ }
  }
  return n;
}
