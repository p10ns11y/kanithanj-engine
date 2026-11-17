// The live app: one page, four places (Today, Find, Applications, Your facts), plus the apply steps and a first-run
// welcome. A thin client: Today and the fact lists are screens the core owns (taps and keys both become the core's
// key tokens, POST /api/keys); search, applications and runs go through the local bridge. Nothing is ever submitted
// from here: "Open the job page" only opens their site, and "I submitted it" is sent only on the person's own tap.
import { parseRoute, hashOf, screenOf, routeOfScreen, tabOf, webUrl, GOTO, type Route } from '../src/app/route';
import { forward, onRow, tap, filterKeys, fixCommand, question, type Screen, type Target } from '../src/today/today';
import { hold, HELD, SETTLE_MS } from '../src/today/gate';
import { isNew, daypart, pulse, type Setup } from '../src/app/words';
import { prepareProblem } from '../src/live/prepare';
import { extra, wants, extraWords, EXTRA_KEYS, type ExtraState } from '../src/live/extras';
import type { Posting } from '../src/live/search';
import type { Pack } from '../src/live/packs';
import type { AppRow } from '../src/live/applications';
import * as V from './views';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const main = $('main'), banner = $('banner'), ask = $<HTMLDialogElement>('ask'), sheet = $<HTMLDialogElement>('sheet'), talk = $<HTMLButtonElement>('talk');
const still = matchMedia('(prefers-reduced-motion: reduce)');

let route: Route = parseRoute(location.hash);
let screen: Screen | null = null;
let setup: Setup = { demo: false, jobs: 0, facts: {}, applications: 0, listBuilt: false, canAdd: false, ownJobs: false };
let live: { packs: Pack[]; applications: AppRow[]; today: string } = { packs: [], applications: [], today: new Date().toISOString().slice(0, 10) };
let fixing: string | null = null, startSaid = '', offline = false, agent = { on: false, says: 'SI agent tools are off. No agent can read this page.' }, hints: ExtraState = 'off';
let ap: V.Applying & { run: string } | null = null;
let rows: Posting[] = [], onToday = new Set<string>();
// When the core's current question (reject, fix) appeared on screen; see src/today/gate.ts.
let asked = '', askedAt: number | null = null, wasOpen = false;

// ---------- the bridge ----------
async function req(path: string, body?: unknown): Promise<{ ok: boolean; j: any }> {
  try {
    const r = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (offline) { offline = false; paintBanner(); }
    return { ok: r.ok, j };
  } catch { offline = true; paintBanner(); return { ok: false, j: { error: 'no answer from the app on this computer' } }; }
}
function paintBanner() {
  banner.innerHTML = offline ? '<p role="alert"><span><b>Lost contact with the app on this computer.</b> It may have been closed. Start it again, then try once more.</span><button data-retry>Try again</button></p>'
    : setup.demo ? '<p><span><b>Sample data.</b> These jobs and facts are made up, so you can look around safely.</span></p>' : '';
}
async function refreshSetup() { const r = await req('/api/setup'); if (r.ok) { setup = r.j; paintNav(); paintBanner(); } }
async function refreshLive() { const r = await req('/api/state'); if (r.ok) live = r.j; }

// ---------- drawing ----------
function paintNav() {
  const tab = tabOf(route);
  for (const a of document.querySelectorAll<HTMLElement>('#nav a')) a.dataset.tab === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  const n = setup.facts.check ?? 0, c = $('nav-count');
  c.hidden = !n; c.innerHTML = n ? `${n}<span class="sr"> to check</span>` : '';
  document.title = `${{ today: 'Today', find: 'Find a job', applications: 'Applications', facts: 'Your facts' }[tab]} · kanithanj`;
}
function html(): string {
  if (route.name === 'start') return V.startView(setup, startSaid);
  if (route.name === 'find') return V.findView();
  if (route.name === 'applications') return V.applicationsView(live.applications ?? []);
  if (route.name === 'apply') return ap ? V.applyView(ap) : V.loading(2);
  if (!screen) return V.loading();
  return screen.view.screen === 'today' ? V.todayView(screen, setup, live.today, { apps: live.applications ?? [], hour: new Date().getHours() }) : V.factsView(screen, setup, fixing);
}
// Redraw, keeping the keyboard focus on the same control and the page where it was.
function render() {
  if (route.name === 'find' && document.getElementById('filters')) return paintResults();
  const k = (document.activeElement as HTMLElement | null)?.dataset?.k;
  main.innerHTML = html();
  if (k) main.querySelector<HTMLElement>(`[data-k="${CSS.escape(k)}"]`)?.focus({ preventScroll: true });
  main.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  if (route.name === 'find') paintResults();
}
function paintResults() {
  const list = document.getElementById('results'); if (!list) return;
  list.innerHTML = V.resultRows(rows, live.today, onToday);
}

// ---------- the core's screens ----------
let busy: Promise<void> = Promise.resolve();
function show(s: Screen) {
  screen = s;
  const q = question(s.view) ?? '';
  if (q !== asked) { asked = q; askedAt = q ? performance.now() : null; }
  // Follow the core: if it moved to another screen (a key, or a question that was waiting), the address follows.
  if (screenOf(route) && s.view.screen !== screenOf(route)) { route = routeOfScreen(s.view.screen); history.replaceState(null, '', hashOf(route)); paintNav(); }
  if (fixing && !s.items.some((i) => i.id === fixing)) fixing = null;
  const opened = s.view.open && !wasOpen; wasOpen = s.view.open;
  if (screenOf(route)) render();
  // On a phone the open job replaces the list: start it at its top.
  if (opened && screenOf(route) && matchMedia('(max-width: 820px)').matches) scrollTo({ top: 0, behavior: 'auto' });
  syncAsk(); syncMic();
}
function took(out: any) {
  // `o` on a job (keyboard only; on screen it is a plain link) gives back the address for us to open.
  for (const a of out.applied ?? []) { const u = webUrl(a.result?.open_url); if (u) window.open(u, '_blank', 'noopener'); }
  if ((out.applied ?? []).some((a: any) => a.op && a.op !== 'nav')) void refreshSetup();
  show(out.screen);
}
// Keys typed by the person. A y or Enter pressed before a question was readable is held, never sent.
function typedKey(t: string, at: number) {
  busy = busy.then(async () => {
    if (hold(t, at, askedAt)) { $('ask-held').textContent = HELD; return; }
    const r = await req('/api/keys', { keys: t });
    if (r.ok) took(r.j);
  });
}
// A tap on a button: the keys that button stands for.
function tapKeys(keys: string): Promise<void> {
  return (busy = busy.then(async () => {
    const r = await req('/api/keys', { keys: screen ? tap(screen.view, keys) : keys });
    if (r.ok) took(r.j);
  }));
}
// Open a job by its id: where it is in the list now, not where it was when the button was drawn.
function openRow(id: string, drawnAt: number) {
  busy = busy.then(async () => {
    const at = screen?.items.findIndex((x) => x.id === id) ?? -1;
    const i = at >= 0 ? at : id ? -1 : drawnAt;
    if (i < 0) return;
    const r = await req('/api/keys', { keys: screen ? tap(screen.view, onRow(i, '<Enter>')) : onRow(i, '<Enter>') });
    if (r.ok) took(r.j);
  });
}
function command(text: string) {
  busy = busy.then(async () => {
    const r = await req('/api/command', { text });
    if (r.ok) return took(r.j);
    // Refused (a question waits, perhaps from another tab): show the core's screen as it is now, question included.
    const v = await req('/api/view'); if (v.ok) show(v.j);
  });
}

// ---------- the question before a final step ----------
const YES: Record<string, string> = { claim_reject: 'Yes, mark it not true', claim_fix: 'Yes, save my wording', claim_verify: 'Yes, confirm it', claim_reopen: 'Yes, check it again' };
function syncAsk() {
  const q = screen ? question(screen.view) : null, yes = $<HTMLButtonElement>('ask-yes'), no = $<HTMLButtonElement>('ask-no');
  if (!q) { if (ask.open) ask.close(); return; }
  $('ask-q').textContent = q; yes.textContent = YES[screen!.view.readback?.op ?? ''] ?? 'Yes'; no.disabled = false;
  if (ask.open) return;
  $('ask-held').textContent = '';
  // The yes button wakes up only after the question has been readable for a moment (same rule as the keys).
  yes.disabled = true; setTimeout(() => { yes.disabled = false; }, SETTLE_MS);
  ask.showModal(); no.focus();
}
// An answer counts only while the core is still asking; a second tap does nothing.
function answer(yes: boolean) {
  $<HTMLButtonElement>('ask-yes').disabled = true; $<HTMLButtonElement>('ask-no').disabled = true;
  const shown = screen?.view.readback ? question(screen.view) : null;
  busy = busy.then(async () => {
    if (!screen?.view.readback) return;
    // Another tab or the agent may have answered it and a different question may be waiting now: a yes counts only
    // for the question he read. If it changed, show the new one instead.
    if (yes) { const v = await req('/api/view'); if (!v.ok || question(v.j.view) !== shown) { if (v.ok) show(v.j); return; } }
    const r = await req('/api/keys', { keys: yes ? 'y' : '<Esc>' });
    if (r.ok) took(r.j); else syncAsk();
  });
}
$('ask-yes').addEventListener('click', (e) => { e.preventDefault(); answer(true); });
$('ask-no').addEventListener('click', (e) => { e.preventDefault(); answer(false); });
ask.addEventListener('cancel', (e) => { e.preventDefault(); answer(false); });

// ---------- places ----------
async function go(first = false) {
  route = parseRoute(location.hash); fixing = null; paintNav();
  const want = screenOf(route);
  if (!first) { main.classList.remove('enter'); void main.offsetWidth; }
  main.classList.add('enter');
  if (want) {
    // A question that is waiting stays in front: show the screen it belongs to instead of leaving it.
    if (screen?.view.readback) show(screen);
    else if (!screen || screen.view.screen !== want) await tapKeys(GOTO[want]);
    if (want === 'today') void refreshLive().then(() => { if (screenOf(route) === 'today') render(); });
    else render();
  } else if (route.name === 'apply') { ap = null; render(); await loadApply(route.url); }
  else { if (route.name === 'applications') await refreshLive(); if (route.name === 'start') await refreshSetup(); render(); if (route.name === 'find') void search(); }
  if (!first) { main.focus({ preventScroll: true }); scrollTo({ top: 0, behavior: still.matches ? 'auto' : 'smooth' }); }
  // Entrances play once per arrival; later redraws (every tap) stay still.
  clearTimeout(entered); entered = window.setTimeout(() => main.classList.remove('enter'), 1200);
}
let entered = 0;
addEventListener('hashchange', () => void go());

// ---------- find ----------
let timer = 0;
async function search() {
  const form = document.getElementById('filters') as HTMLFormElement | null; if (!form) return;
  const f = new FormData(form), q = new URLSearchParams();
  for (const k of ['q', 'maxAge']) q.set(k, String(f.get(k) ?? ''));
  for (const k of ['region', 'workplace', 'role', 'seniority']) q.set(k, f.getAll(k).join(','));
  for (const k of ['undated', 'past']) if (f.get(k)) q.set(k, '1');
  const count = $('count');
  const [r, t] = await Promise.all([req(`/api/search?${q}`), req('/api/today')]);
  if (t.ok && Array.isArray(t.j?.rows)) onToday = new Set(t.j.rows.map((x: { url: string }) => x.url));
  if (!r.ok) { rows = []; paintResults(); count.textContent = 'The job list could not be read just now. Try again in a moment.'; return; }
  rows = r.j.rows; paintResults();
  const said = (x: any) => (x.shown ? `${x.shown} of ${x.total} jobs match. Jobs you have answers for come first, then the newest.` : x.total ? `None of your ${x.total} jobs match. Try fewer filters or other words.` : 'There are no jobs in your list yet. Add some under More, “Add jobs or facts”.');
  count.textContent = said(r.j);
  // Ask the job sites whether the first results are still open (only when the bridge has a checker).
  const unknown = rows.slice(0, 25).filter((x) => x.status === 'unknown').map((x) => x.url);
  if (unknown.length && (await req('/api/check', { urls: unknown })).ok) { const again = await req(`/api/search?${q}`); if (again.ok) { rows = again.j.rows; paintResults(); count.textContent = said(again.j); } }
}
main.addEventListener('input', (e) => {
  if (!(e.target as HTMLElement).closest('#filters')) return;
  clearTimeout(timer); timer = window.setTimeout(() => void search(), 180);
});

// ---------- apply: three steps, all his ----------
// Where an application stands comes only from the core's run record, never from this browser's memory: a browser can
// outlive the data (a new store, another computer), and must not show a step the record does not have.
async function loadApply(url: string) {
  const e = encodeURIComponent(url);
  const [job, st] = await Promise.all([req(`/api/job?url=${e}`), req(`/api/run/status?url=${e}`)]);
  ap = { url, row: job.ok ? job.j.row : null, pack: job.ok ? job.j.pack : null, today: job.ok ? job.j.today : live.today, run: st.ok ? st.j.run : '',
    opened: st.ok && (st.j.opened || st.j.sent), sent: st.ok && st.j.sent, due: st.ok ? st.j.due : null, followups: '', problem: '', busy: '' };
  if (parseRoute(location.hash).name === 'apply') render();
}
async function act(name: string) {
  if (!ap || !ap.row || ap.busy) return;
  const a = ap;
  if (name === 'open') {
    // Open the tab inside the tap itself, so the browser allows it; point it at the job once the core has answered.
    const tabWin = window.open('about:blank', '_blank');
    a.busy = 'open'; a.problem = ''; render();
    // No answers yet: make them ready first (from confirmed facts only). If that fails, the page still opens.
    if (!a.pack && !a.sent) {
      const d = await req('/api/draft', { url: a.url });
      if (d.ok) { const j = await req(`/api/job?url=${encodeURIComponent(a.url)}`); if (j.ok) a.pack = j.j.pack; void refreshSetup(); }
      else a.problem = 'Your answers could not be made ready, so fill their form yourself.';
    }
    const p = await req('/api/run/prepare', { url: a.url });
    const problem = prepareProblem(p.ok ? p.j : { error: p.j.error }, a.url, a.pack);
    if (problem) { tabWin?.close(); a.busy = ''; a.problem = problem; return render(); }
    a.run = p.j.run;
    // Already sent: just show the job page again; the record is not touched.
    const r = p.j.sent ? { ok: true, j: { url: a.row!.url } } : await req('/api/run/apply', { run: a.run });
    if (!r.ok) { tabWin?.close(); a.busy = ''; a.problem = `The job page could not be opened from here (${r.j.error ?? 'no answer'}). Nothing was changed.`; return render(); }
    const target = webUrl(r.j.url) ?? webUrl(a.row!.url);
    if (!target) { tabWin?.close(); a.busy = ''; a.problem = 'This job has no web address, so its page cannot be opened from here.'; return render(); }
    if (tabWin) { tabWin.opener = null; tabWin.location.replace(target); } else a.problem = 'Your browser stopped the new tab. Use “Read the job post” on the Today list, or allow pop-ups for this page and press the button again.';
    a.opened = true; a.sent = !!p.j.sent; a.busy = '';
    return render();
  }
  if (name === 'sent') {
    a.busy = 'sent'; render();
    const r = await req('/api/run/submitted', { run: a.run, by: 'you' });
    a.busy = '';
    if (!r.ok) { a.problem = `That was not written down: ${r.j.error ?? 'no answer from the app'}. Nothing was changed.`; await loadApply(a.url); ap!.problem = a.problem; return render(); }
    // Only what the core's record now says: sent, and its follow-up date.
    a.sent = !!r.j.sent; a.due = r.j.due ?? null; a.followups = '';
    if (a.sent) { await refreshLive(); a.week = pulse(live.applications ?? [], live.today).sentWeek; }
    if (!a.sent) a.problem = 'The record does not show it as sent. Nothing was changed; try again.';
    render(); main.querySelector<HTMLElement>('.now a')?.focus();
  }
}

// ---------- taps ----------
async function copy(btn: HTMLButtonElement) {
  const was = btn.textContent;
  try { await navigator.clipboard.writeText(btn.dataset.copy ?? ''); btn.textContent = 'Copied ✓'; }
  catch { btn.textContent = 'Could not copy: select the text instead'; }
  setTimeout(() => { if (btn.isConnected) btn.textContent = was; }, 1600);
}
document.addEventListener('click', (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>('button, a'); if (!t) return;
  const d = t.dataset;
  if (d.retry !== undefined) return void boot();
  if (t.id === 'more') return openSheet(V.moreMenu(screen, agent, { on: hints !== 'off', says: extraWords('Richer hints', hints) }));
  if (d.menu === 'close') return sheet.close();
  if (d.menu === 'keys') return openSheet(V.keysSheet(screen?.view.screen ?? 'today'));
  // Extras: the choice is remembered on this computer; the page starts again so off is exactly the plain page.
  if (d.menu === 'agent' || d.menu === 'hints') { try { localStorage.setItem(EXTRA_KEYS[d.menu], d.to ?? 'off'); } catch { /* cannot be remembered */ } return location.reload(); }
  if (d.menuKeys !== undefined) { sheet.close(); if (!screenOf(route)) location.hash = '#/today'; return void tapKeys(d.menuKeys); }
  if (d.menuCmd !== undefined) { sheet.close(); return command(d.menuCmd); }
  if (d.go) { sheet.close(); location.hash = d.go; return; }
  if (d.row !== undefined) return void openRow(d.id ?? '', Number(d.row));
  if (d.cmd !== undefined) return command(d.cmd);
  if (d.rowKeys !== undefined) { const [i, k] = d.rowKeys.split(':'); return void tapKeys(onRow(Number(i), k)); }
  if (d.keys !== undefined) return void tapKeys(d.keys);
  if (d.fix !== undefined) { fixing = d.fix || null; render(); if (fixing) { const i = $<HTMLInputElement>('fx'); i?.focus(); i?.select(); } return; }
  if (d.copy !== undefined) return void copy(t as HTMLButtonElement);
  if (d.act) return void act(d.act);
});
document.addEventListener('submit', (e) => {
  const f = e.target as HTMLFormElement;
  if (f.method === 'dialog') return;
  e.preventDefault();
  if (f.dataset.form === 'filter') return void tapKeys(filterKeys(String(new FormData(f).get('q') ?? '')));
  if (f.dataset.form === 'fix') {
    const id = f.dataset.id ?? '', v = String(new FormData(f).get('value') ?? '').trim();
    const old = screen?.items.find((i) => i.id === id)?.row as { value?: string } | undefined;
    fixing = null;
    if (!v || v === old?.value) return render();
    // The core asks before it saves: the question shows the old and the new wording.
    busy = busy.then(async () => { const r = await req('/api/command', { text: fixCommand(id, v) }); if (r.ok) took(r.j); });
  }
});
// First run: a file he picks is read here and handed to the bridge as text.
document.addEventListener('change', async (e) => {
  const i = e.target as HTMLInputElement, kind = i.dataset?.add, file = i.files?.[0];
  if (!kind || !file) return;
  startSaid = 'Reading the file…'; render();
  const r = await req('/api/add', { kind, text: await file.text() });
  startSaid = r.ok ? r.j.said : `That did not work: ${r.j.error ?? 'the file could not be read'}`;
  await Promise.all([refreshSetup(), refreshLive()]);
  if (r.ok && kind === 'jobs') { const v = await req('/api/view'); if (v.ok) screen = v.j; }
  render();
});

// ---------- the More sheet ----------
function openSheet(body: string) { sheet.innerHTML = body; if (!sheet.open) sheet.showModal(); sheet.querySelector<HTMLElement>('button')?.focus(); }
sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); });

// ---------- keys: accelerators for people who want them ----------
document.addEventListener('keydown', (ev) => {
  if (sheet.open) return;
  const el = ev.target as HTMLElement;
  const target: Target = el.matches?.('input:not([type=checkbox]):not([type=file]), textarea, select, [contenteditable]') ? 'text' : el.matches?.('button, a, summary, input') ? 'control' : 'page';
  if (target === 'text') { if (ev.key === 'Escape') el.blur(); return; }
  if (ev.key === '?' && !ask.open) { ev.preventDefault(); return openSheet(V.keysSheet(screen?.view.screen ?? 'today')); }
  if (!screenOf(route) && !ask.open) { if (route.name === 'find' && ev.key === '/') { ev.preventDefault(); document.getElementById('q')?.focus(); } return; }
  const t = forward(ev, target);
  if (t === null) return;
  ev.preventDefault();
  typedKey(t, performance.now());
});

// ---------- voice: hold to talk, only while the core says the mic is open ----------
let rec: MediaRecorder | null = null, stream: MediaStream | null = null;
function syncMic() {
  const open = !!screen?.voice && screen.voice.mic !== 'muted';
  talk.hidden = !open;
  if (!open && stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
}
talk.addEventListener('pointerdown', async () => {
  if (talk.hidden || rec) return;
  try { stream ??= await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return; }
  const parts: Blob[] = [];
  rec = new MediaRecorder(stream);
  rec.ondataavailable = (e) => parts.push(e.data);
  rec.onstop = () => {
    rec = null;
    busy = busy.then(async () => {
      try {
        const r = await fetch(`/api/voice?focused=${document.hasFocus() ? 1 : 0}`, { method: 'POST', body: new Blob(parts) });
        const j = await r.json().catch(() => ({}));
        if (r.ok) show(j.screen);
      } catch { /* the banner says so on the next request */ }
      if (screen?.voice?.mic !== 'listening' && stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
    });
  };
  busy = busy.then(async () => { await req('/api/voice_start', {}); });
  rec.start();
});
for (const ev of ['pointerup', 'pointerleave'] as const) talk.addEventListener(ev, () => rec?.stop());

// ---------- the light: the page follows the time of day (its real clock, nothing else) ----------
const light = () => { document.documentElement.dataset.daypart = daypart(new Date().getHours()); };
light(); setInterval(light, 5 * 60_000);

// ---------- start ----------
async function boot() {
  const [s, , v] = await Promise.all([req('/api/setup'), refreshLive(), req('/api/view')]);
  if (s.ok) setup = s.j;
  if (v.ok) {
    screen = v.j;
    const q = question(screen!.view) ?? ''; asked = q; askedAt = q ? performance.now() : null;
    // A question left open (it survives a restart) comes back on its own screen, still unanswered.
    if (screen!.view.readback) history.replaceState(null, '', hashOf(routeOfScreen(screen!.view.screen)));
    else if (!location.hash && isNew(setup)) history.replaceState(null, '', '#/start');
  }
  paintBanner();
  await go(true);
  syncAsk(); syncMic();
}
void boot();

// Optional SI agent surface (WebMCP), off unless he turned it on. Read and move on Today, search jobs; nothing else.
// Agent keys queue behind his own, never open a URL, and never reach the fact lists (src/live/agent.ts).
const port = {
  view: async () => (await req('/api/view')).j,
  keys: (k: string) => { const out = busy.then(async () => { const r = await req('/api/keys', { keys: k }); if (r.ok) show(r.j.screen); return r.j; }); busy = out.then(() => undefined, () => undefined); return out; },
  search: async (q: URLSearchParams) => (await req(`/api/search?${q}`)).j,
};
import('./enhance').then(({ enhance }) => enhance(port, $('agent-slot'))).then((a) => { agent = a; }).catch(() => {});

// Optional richer hints (ui-sdk): loaded only when he turned them on; a failed load changes nothing.
let hintsOn = false;
try { hintsOn = wants(localStorage.getItem(EXTRA_KEYS.hints)); } catch { /* no storage: off */ }
let ui: typeof import('./enhance-ui') | null = null;
void extra(hintsOn, async () => { ui = await import('./enhance-ui'); await ui.load(); }, () => ui!.apply()).then((s) => { hints = s; });
