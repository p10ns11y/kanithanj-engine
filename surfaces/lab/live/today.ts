// Today glue: a thin client. Each key press goes to the core as a CCM token (POST /api/keys -> kanithanj-state
// call keys); the core parses, runs and returns the screen, which we draw. `o` gives back a URL for us to open.
import { render, token, type Screen } from '../src/today/today';

const root = document.getElementById('tw')!;
const err = document.getElementById('tw-err')!;
const show = (s: Screen) => { root.innerHTML = render(s); root.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' }); };
async function post(path: string, body: unknown) {
  const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  err.hidden = r.ok; err.textContent = r.ok ? '' : j.error ?? `${path}: ${r.status}`;
  return r.ok ? j : null;
}
let busy = Promise.resolve();
document.addEventListener('keydown', (ev) => {
  const t = token(ev);
  if (t === null) return;
  ev.preventDefault();
  busy = busy.then(async () => {
    const out = await post('/api/keys', { keys: t });
    if (!out) return;
    for (const a of out.applied ?? []) if (a.result?.open_url) window.open(a.result.open_url, '_blank', 'noopener');
    show(out.screen);
  });
});
// '#keys=...' replays a key sequence on load (links and screenshots), e.g. #keys=2j<Enter>w
const replay = decodeURIComponent(location.hash.match(/keys=([^&]*)/)?.[1] ?? '');
void (replay ? post('/api/keys', { keys: replay }).then((o) => o && show(o.screen)) : fetch('/api/view').then((r) => r.json()).then(show));
