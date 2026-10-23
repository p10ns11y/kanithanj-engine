// Today glue: fetch the persisted list from the bridge, Vim keys through src/today/today, open postings in a new tab.
import { key, render, startUi, visible, type Today } from '../src/today/today';

const root = document.getElementById('tw')!;
const err = document.getElementById('tw-err')!;
let today: Today | null = null;
// '#open' / '#open,why' deep-link the detail pane (handy for links and screenshots).
let ui = { ...startUi(), open: location.hash.includes('open'), why: location.hash.includes('why') };
const show = () => { if (today) { root.innerHTML = render(today, ui); root.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' }); } };
async function load(refresh = false) {
  const r = await fetch('/api/today', { method: refresh ? 'POST' : 'GET' });
  const body = await r.json().catch(() => ({}));
  err.hidden = r.ok; err.textContent = r.ok ? '' : body.error ?? `today: ${r.status}`;
  if (r.ok) { today = body; show(); }
}
document.addEventListener('keydown', (ev) => {
  if (!today || ev.metaKey || ev.ctrlKey || ev.altKey) return;
  const rows = visible(today, ui.query);
  const step = key(ui, ev.key, rows.length, rows[ui.cursor]);
  if (step.ui !== ui || step.effect) ev.preventDefault();
  ui = step.ui; show();
  if (step.effect && 'open' in step.effect) window.open(step.effect.open, '_blank', 'noopener');
  if (step.effect && 'refresh' in step.effect) void load(true);
});
void load();
