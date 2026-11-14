// Today glue: a thin client. Each key press goes to the core as a CCM token (POST /api/keys -> kanithanj-state
// call keys); the core parses, runs and returns the screen, which we draw. `o` gives back a URL for us to open.
import { render, token, type Screen } from '../src/today/today';

const root = document.getElementById('tw')!;
const err = document.getElementById('tw-err')!;
let mic: Screen['voice'] = undefined;
const show = (s: Screen) => { mic = s.voice; syncMic(); root.innerHTML = render(s); root.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' }); };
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

// Push-to-talk: hold the mic button. Only when the core says the mic is open (ptt or listening); when muted no
// audio stream exists at all. Speech start fixes references in the core; the clip goes to our own local server.
const btn = document.getElementById('tw-ptt') as HTMLButtonElement | null;
let rec: MediaRecorder | null = null;
let stream: MediaStream | null = null;
function syncMic() {
  if (btn) btn.disabled = !mic || mic.mic === 'muted';
  if ((!mic || mic.mic === 'muted') && stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
}
btn?.addEventListener('pointerdown', async () => {
  if (!mic || mic.mic === 'muted' || rec) return;
  stream ??= await navigator.mediaDevices.getUserMedia({ audio: true });
  const parts: Blob[] = [];
  rec = new MediaRecorder(stream);
  rec.ondataavailable = (e) => parts.push(e.data);
  rec.onstop = () => {
    rec = null;
    busy = busy.then(async () => {
      const r = await fetch(`/api/voice?focused=${document.hasFocus() ? 1 : 0}`, { method: 'POST', body: new Blob(parts) });
      const j = await r.json().catch(() => ({}));
      err.hidden = r.ok; err.textContent = r.ok ? '' : j.error ?? `voice: ${r.status}`;
      if (r.ok) show(j.screen);
      if (mic?.mic !== 'listening' && stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
    });
  };
  busy = busy.then(() => post('/api/voice_start', {}).then(() => undefined));
  rec.start();
});
for (const ev of ['pointerup', 'pointerleave'] as const) btn?.addEventListener(ev, () => rec?.stop());

// Optional SI agent surface (WebMCP): off unless he opts in with ?agent=on. Agent keys queue behind his own and
// never open a URL (out.applied is ignored); the allowlist of keys lives in src/live/agent.ts.
const port = {
  view: () => fetch('/api/view').then((r) => r.json()),
  keys: (k: string) => {
    const out = busy.then(async () => { const o = await post('/api/keys', { keys: k }); if (o) show(o.screen); return o; });
    busy = out.then(() => undefined, () => undefined);
    return out;
  },
  search: (q: URLSearchParams) => fetch('/api/search?' + q).then((r) => r.json()),
};
import('./enhance').then(({ enhance }) => enhance('today', port, document.querySelector<HTMLElement>('.brand')!)).catch(() => {});
