// Confirm screen glue: fetch the profile from the bridge, keys through src/profile/confirm, requests back to the core.
import { key, queue, render, startUi, type Profile, type Request } from '../src/profile/confirm';

const root = document.getElementById('pc')!;
const err = document.getElementById('pc-err')!;
let profile: Profile = { entities: [], counts: {} };
let ui = startUi();

const show = () => { root.innerHTML = render(profile, ui); root.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' }); };
async function load() {
  const r = await fetch('/api/profile');
  if (!r.ok) { err.hidden = false; err.textContent = (await r.json().catch(() => ({}))).error ?? `profile: ${r.status}`; return; }
  profile = await r.json(); err.hidden = true; show();
}
async function send(req: Request) {
  const r = await fetch('/api/claim', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(req) });
  const out = await r.json().catch(() => ({}));
  err.hidden = r.ok; err.textContent = r.ok ? '' : out.error ?? `claim: ${r.status}`;
  await load();
}
document.addEventListener('keydown', (ev) => {
  if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
  const q = queue(profile, ui.showAll);
  const step = key(ui, ev.key, q.length, q[ui.cursor]?.claim);
  if (step.ui !== ui || step.request) ev.preventDefault();
  ui = step.ui; show();
  if (step.request) void send(step.request);
});
void load();
