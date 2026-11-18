// Prototype page: plays the core fixture on its own clock, pauses at each wait for the person's tap, paints render().
import { parseStream, type CoreEvent } from '../src/contract';
import { action, type UserAction } from '../src/actions';
import { screen, render, type Screen } from '../src/screen';
import { tools, type Port, type Target } from '../src/agent-surface';
import { LAYERS } from './placeholder';
import { segments, eventsAt, progressAt, span } from '../src/trace';
import { mountTrace } from './trace-gsap';
import { mountCharacter } from './character-rive';
import RAW from '../../../core/tests/fixtures/events.jsonl?raw';

const all: CoreEvent[] = parseStream(RAW).map((e) => Array.isArray(e.data.ranked)
  ? { ...e, data: { ...e.data, ranked: e.data.ranked.map((r: any) => ({ ...r, ...(LAYERS[r.id] ?? {}) })) } } : e);
const run = all[0].run_id;
const app = document.getElementById('app')!, live = document.getElementById('live')!;
let clock = 0, shown = 0, paused = false, last = performance.now();
const acts: UserAction[] = []; const actT: number[] = [];
const segs = segments(all);
const trace = mountTrace(document.getElementById('trace'), segs, span(segs), (t) => seek(t));
const character = mountCharacter(document.getElementById('character')!);
const speed = Number(new URLSearchParams(location.search).get('speed') ?? 1);

let current: Screen;
function paint(fresh?: CoreEvent) {
  const s = current = screen(all.slice(0, shown), acts.filter((_, i) => actT[i] <= clock));
  app.innerHTML = render(s);
  character.set(s.character);
  trace?.update(clock, progressAt(segs, clock));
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
  acts.push(a); actT.push(clock);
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
// Scrub: the screen is rebuilt from the events up to t (and taps made before t), the same forward and back.
function seek(t: number) {
  clock = t; shown = eventsAt(all, t).length; paint(all[shown - 1]);
}
(window as any).seek = seek;
paint(); requestAnimationFrame(tick);

// Optional agent surface (WebMCP). The port has no tap, so every wait stays the person's. Loaded only when the browser
// has WebMCP; never in Tauri; off with ?enhance=off. Pointing is a passing outline: no focus, so a stray Enter can't tap.
const port: Port = {
  getScreen: () => current, clock: () => clock, seek: (t) => seek(t),
  point: (t: Target) => {
    const el = t === 'next' ? app.querySelector('.next') : app.querySelector(`.card[data-id="${CSS.escape(t.slice(5))}"]`);
    if (!el) return false;
    app.querySelectorAll('.agent-point').forEach((x) => x.classList.remove('agent-point'));
    el.classList.add('agent-point'); el.scrollIntoView({ block: 'nearest' });
    return true;
  },
};
if (!('__TAURI_INTERNALS__' in window) && new URLSearchParams(location.search).get('enhance') !== 'off') {
  import('./enhance/webmcp').then(({ detect, register }) => {
    const mc = detect();
    if (!mc) return;
    const off = register(mc, tools(port));
    addEventListener('pagehide', off, { once: true });
  }).catch(() => {});
}
