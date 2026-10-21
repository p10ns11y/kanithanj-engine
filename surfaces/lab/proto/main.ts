// Prototype page: plays the core fixture on its own clock, pauses at each wait for the person's tap, paints render().
import { parseStream, type CoreEvent } from '../src/contract';
import { action, type UserAction } from '../src/actions';
import { screen, render } from '../src/screen';
import { LAYERS } from './placeholder';
import RAW from '../../../core/tests/fixtures/events.jsonl?raw';

const all: CoreEvent[] = parseStream(RAW).map((e) => Array.isArray(e.data.ranked)
  ? { ...e, data: { ...e.data, ranked: e.data.ranked.map((r: any) => ({ ...r, ...(LAYERS[r.id] ?? {}) })) } } : e);
const run = all[0].run_id;
const app = document.getElementById('app')!, live = document.getElementById('live')!;
let clock = 0, shown = 0, paused = false, last = performance.now();
const acts: UserAction[] = [];
const speed = Number(new URLSearchParams(location.search).get('speed') ?? 1);

function paint(fresh?: CoreEvent) {
  const s = screen(all.slice(0, shown), acts);
  app.innerHTML = render(s);
  paused = s.next !== null;
  document.body.dataset.state = s.state;
  if (fresh) {
    const lane = fresh.system;
    live.className = `live live-${lane}`;
    live.textContent = fresh.data.text ?? fresh.data.title ?? (fresh.data.reading ? `reading ${fresh.data.reading.join(', ')}` : `${fresh.step} · ${fresh.status}`);
    if (lane === 's2') stream(live);
  }
  app.querySelector<HTMLButtonElement>('.next')?.addEventListener('click', () => tap(s.next!.action));
}

// S2 text arrives as a stream; S1 snaps in at once (class only, no delay).
function stream(el: HTMLElement) {
  const full = el.textContent ?? ''; let i = 0; el.textContent = '';
  const step = () => { el.textContent = full.slice(0, (i += 3)); if (i < full.length) requestAnimationFrame(step); };
  step();
}

function tap(name: string) {
  const ev = all.slice(0, shown);
  const a = name === 'choose' ? action.choose(run, ev.find((e) => e.data.ranked)?.data.ranked[0].id)
    : name === 'approve_answer' ? action.approve_answer(run, ev.at(-1)!.data.answer_id)
    : name === 'show_field' ? action.show_field(run, ev.at(-1)!.data.field)
    : action.confirm_submitted(run);
  acts.push(a);
  (window as any).taps = acts.length;
  paused = false; last = performance.now(); paint();
}

function tick(now: number) {
  if (!paused) clock += ((now - last) / 1000) * speed;
  last = now;
  while (!paused && shown < all.length && all[shown].t <= clock) { shown++; paint(all[shown - 1]); }
  (window as any).done = shown === all.length;
  requestAnimationFrame(tick);
}
paint(); requestAnimationFrame(tick);
