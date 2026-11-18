// The live app: one page, four places (Today, Find, Applications, Your facts), plus the apply steps and a first-run
// welcome. A thin client: Today and the fact lists are screens the core owns (taps and keys both become the core's
// key tokens, POST /api/keys); search, applications and runs go through the local bridge. Nothing is ever submitted
// from here: "Open the job page" only opens their site, and "I submitted it" is sent only on the person's own tap.
import { parseRoute, hashOf, screenOf, routeOfScreen, tabOf, webUrl, GOTO, type Route } from '../src/app/route';
import { forward, onRow, tap, filterKeys, fixCommand, question, type Screen, type Target } from '../src/today/today';
import { hold, HELD } from '../src/today/gate';
import { isNew, daypart, pulse, kaniSays, jobCard, findSays, indexAgeNote, type Setup } from '../src/app/words';
import { prepareProblem } from '../src/live/prepare';
import { extra, wants, extraWords, EXTRA_KEYS, type ExtraState } from '../src/live/extras';
import type { Posting } from '../src/live/search';
import type { Pack } from '../src/live/packs';
import type { AppRow } from '../src/live/applications';
import * as V from './views';
import { createActor } from 'xstate';
import { applyMachine, questionMachine, linkMachine, moodMachine, type ApplyPorts, type ApplyPlace } from '../src/live/machines';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const main = $('main'), banner = $('banner'), ask = $<HTMLDialogElement>('ask'), sheet = $<HTMLDialogElement>('sheet'), talk = $<HTMLButtonElement>('talk');
const still = matchMedia('(prefers-reduced-motion: reduce)');

let route: Route = parseRoute(location.hash);
let screen: Screen | null = null;
let setup: Setup = { demo: false, jobs: 0, facts: {}, applications: 0, listBuilt: false, canAdd: false, ownJobs: false };
let live: { packs: Pack[]; applications: AppRow[]; today: string; index_age?: { newest?: string | null; age_days?: number | null; stale?: boolean } | null } = { packs: [], applications: [], today: new Date().toISOString().slice(0, 10) };
const openGroups = new Set<string>(), ticked = new Set<string>();
let consent: V.Consent | null = null, consentLater = false, activity: Parameters<typeof V.activityView>[0] = null;
let fixing: string | null = null, startSaid = '', offline = false, agent = { on: false, says: 'SI agent tools are off. No agent can read this page.' }, hints: ExtraState = 'off';
let rows: Posting[] = [], onToday = new Set<string>();
// When the core's current question (reject, fix) appeared on screen; see src/today/gate.ts.
let asked = '', askedAt: number | null = null, wasOpen = false;

// ---------- the bridge ----------
let inFlight = 0, busyTimer = 0;
async function req(path: string, body?: unknown): Promise<{ ok: boolean; j: any }> {
  // Kani thinks only when the app is actually working for more than a moment.
  if (inFlight++ === 0) busyTimer = window.setTimeout(() => mood.send({ type: 'busy' }), 300);
  try {
    return await reqOnce(path, body);
  } finally { if (--inFlight === 0) { clearTimeout(busyTimer); mood.send({ type: 'done' }); } }
}
async function reqOnce(path: string, body?: unknown): Promise<{ ok: boolean; j: any }> {
  try {
    const r = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (offline) link.send({ type: 'hello', boot: setup.boot });
    return { ok: r.ok, j };
  } catch { link.send({ type: 'miss' }); return { ok: false, j: { error: 'no answer from the app on this computer' } }; }
}
function paintBanner() {
  const back = !offline && Date.now() - backSaid < 2500;
  const age = indexAgeNote(live.index_age);
  const ageHtml = age ? `<p role="status"><span>${age.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] ?? c))}</span></p>` : '';
  banner.innerHTML = (back ? '<p class="back" role="status"><span><b>Back in touch.</b> Everything here is up to date.</span></p>' : offline ? '<p role="alert"><span><b>Lost contact with the app on this computer.</b> It may have been closed. Start it again, then try once more.</span><button data-retry>Try again</button></p>'
    : setup.demo ? '<p><span><b>Sample data.</b> These jobs and facts are made up, so you can look around safely.</span></p>' : '') + ageHtml;
}
async function refreshSetup() { const r = await req('/api/setup'); if (r.ok) { setup = r.j; link.send({ type: 'hello', boot: r.j.boot }); paintNav(); paintBanner(); } }


// ---------- Kani, the companion (moodMachine): it shows what is true, and says it ----------
const kani = $('kani'), kaniSaysEl = $('kani-says');
const mood = createActor(moodMachine).start();
mood.subscribe((m) => { kani.dataset.mood = String(m.value); });
let sayTimer = 0, lastSaid = '';
function say(text: string, ms = 6500) {
  if (!text) return;
  lastSaid = text; kaniSaysEl.textContent = text; kaniSaysEl.hidden = false; kani.classList.add('speaking');
  clearTimeout(sayTimer); sayTimer = window.setTimeout(() => { kaniSaysEl.hidden = true; kani.classList.remove('speaking'); }, ms);
}
function todayLine() {
  const sent = new Set((live.applications ?? []).filter((a) => a.state.sent).map((a) => a.url));
  const it = screen && screen.view.screen === 'today' ? [...screen.items].filter((x) => !sent.has((x.row as any).url)).sort((a, b) => (b.row as any).score - (a.row as any).score)[0] : undefined;
  const best = it ? jobCard(it.row as any) : null;
  return kaniSays(pulse(live.applications ?? [], live.today), best && { title: best.title, firm: best.firm, score: best.score }, new Date().getHours(), setup.listBuilt ? 0 : setup.jobs);
}
$('kani-me').addEventListener('click', () => { if (!kaniSaysEl.hidden) { kaniSaysEl.hidden = true; return; } say(todayLine()); });
// Its eyes follow the pointer a little (not when he asked for less motion).
let look = 0;
addEventListener('pointermove', (e) => {
  if (still.matches || look) return;
  look = requestAnimationFrame(() => {
    look = 0;
    const r = kani.getBoundingClientRect(), dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2), d = Math.hypot(dx, dy) || 1;
    kani.style.setProperty('--lx', `${((dx / d) * Math.min(3, d / 60)).toFixed(2)}px`); kani.style.setProperty('--ly', `${((dy / d) * Math.min(3, d / 60)).toFixed(2)}px`);
  });
});
// Night with nothing waiting: Kani dozes. Morning: awake.
const dayNight = () => mood.send({ type: daypart(new Date().getHours()) === 'night' ? 'night' : 'day' });
dayNight(); setInterval(dayNight, 5 * 60_000);
// Numbers count up to the core's score when a place is entered (the final number is always the core's).
function countUp() {
  if (still.matches) return;
  for (const b of main.querySelectorAll<HTMLElement>('[data-count]')) {
    const to = Number(b.dataset.count), t0 = performance.now();
    const step = (t: number) => { const k = Math.min(1, (t - t0) / 700), e = 1 - Math.pow(1 - k, 3); b.textContent = String(Math.round(to * e)); if (k < 1) requestAnimationFrame(step); else b.textContent = String(to); };
    requestAnimationFrame(step);
  }
}

// ---------- the line to the app on this computer (link machine) ----------
// Lost: say so. Back: say so for a moment and read the page again. Started again (perhaps on another data store):
// read everything again, so no page shows a step its record does not have (docs/statecharts, Apply.tla).
const link = createActor(linkMachine).start();
let backSaid = 0;
link.subscribe((snap) => { const lost = snap.value === 'lost'; if (lost !== offline) { offline = lost; paintBanner(); } });
link.on('back', () => { backSaid = Date.now(); paintBanner(); say('Back in touch. Everything is up to date.', 3500); void go(); setTimeout(paintBanner, 2600); });
link.on('restarted', () => { void boot(); });
const listen = () => { if (document.visibilityState === 'visible') void refreshSetup(); };
addEventListener('focus', listen); document.addEventListener('visibilitychange', listen); setInterval(listen, 20_000);
async function refreshLive() { const r = await req('/api/state'); if (r.ok) { live = r.j; paintBanner(); } }

// ---------- drawing ----------
function paintNav() {
  const tab = tabOf(route);
  for (const a of document.querySelectorAll<HTMLElement>('#nav a')) a.dataset.tab === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  const n = setup.answer ?? setup.facts.check ?? 0, c = $('nav-count');
  c.hidden = !n; c.innerHTML = n ? `${n}<span class="sr"> to check</span>` : '';
  document.title = `${{ today: 'Today', find: 'Find a job', applications: 'Applications', facts: 'Your facts', activity: 'What changed' }[tab]} · kanithanj`;
}
function html(): string {
  if (route.name === 'start') return V.startView(setup, startSaid);
  if (route.name === 'find') return V.findView();
  if (route.name === 'applications') return V.applicationsView(live.applications ?? []);
  if (route.name === 'activity') return V.activityView(activity, consent);
  if (route.name === 'apply') { const a = applyingView(); return a ? V.applyView(a) : V.loading(2); }
  if (!screen) return V.loading();
  return screen.view.screen === 'today' ? V.consentCard(consentLater ? null : consent) + V.todayView(screen, setup, live.today, { apps: live.applications ?? [], hour: new Date().getHours() }) : V.factsView(screen, setup, fixing, openGroups, ticked);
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
  // A rebuilt list has a new best match: Kani says the new one, never the old.
  if ((out.applied ?? []).some((a: any) => a.op === 'today') && route.name === 'today') say(todayLine());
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
// The dialog is a view of the question machine (src/live/machines.ts): while the question is being read (settling)
// a yes is held and said so; a different question (another tab) must be read first; answering is one request.
const asking = createActor(questionMachine).start();
asking.subscribe((snap) => {
  const yes = $<HTMLButtonElement>('ask-yes'), no = $<HTMLButtonElement>('ask-no'), v = snap.value;
  yes.disabled = v !== 'ready'; no.disabled = typeof v === 'object';
  yes.classList.toggle('waking', v === 'settling');
  $('ask-held').textContent = v === 'settling' && snap.context.held ? HELD : '';
  if (v === 'closed') { if (ask.open) { ask.close(); mood.send({ type: 'answered' }); } return; }
  $('ask-q').textContent = snap.context.text;
  if (!ask.open) { ask.showModal(); no.focus(); mood.send({ type: 'ask' }); }
});
function syncAsk() {
  const q = screen ? question(screen.view) : null;
  if (!q) return void asking.send({ type: 'gone' });
  $<HTMLButtonElement>('ask-yes').textContent = YES[screen!.view.readback?.op ?? ''] ?? 'Yes';
  asking.send({ type: 'ask', text: q });
}
// An answer counts only while the core is still asking the question that was read.
function answer(yes: boolean) {
  asking.send({ type: yes ? 'yes' : 'no' });
  const v = asking.getSnapshot().value as { answering?: string } | string;
  if (typeof v !== 'object') return;
  const shown = asking.getSnapshot().context.text;
  busy = busy.then(async () => {
    if (!screen?.view.readback) return void asking.send({ type: 'gone' });
    if (yes) { const r = await req('/api/view'); if (!r.ok || question(r.j.view) !== shown) { if (r.ok) show(r.j); return; } }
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
  } else if (route.name === 'apply') { startApply(route.url); render(); }
  else { if (route.name === 'activity') { activity = null; render(); const r = await req('/api/activity?n=80'); if (r.ok) activity = r.j; }
    if (route.name === 'applications') await refreshLive(); if (route.name === 'start') await refreshSetup(); render(); if (route.name === 'find') void search(); }
  if (!first) { main.focus({ preventScroll: true }); scrollTo({ top: 0, behavior: still.matches ? 'auto' : 'smooth' }); }
  countUp();
  if (route.name === 'today') { const l = todayLine(); if (l !== lastSaid) say(l); }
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
  const age = q.get('maxAge') ? Number(q.get('maxAge')) : null;
  const said = (x: any) => findSays(x, age, live.today);
  count.textContent = said(r.j);
  // Ask the job sites whether the first results are still open (only when the bridge has a checker).
  const unknown = rows.slice(0, 25).filter((x) => x.status === 'unknown').map((x) => x.url);
  if (!unknown.length) return;
  if (consent?.state === 'off') {
    count.insertAdjacentHTML('beforeend', ` <button class="mini" data-check-sites>Ask job sites which are still open</button>`);
    return;
  }
  if ((await req('/api/check', { urls: unknown })).ok) { const again = await req(`/api/search?${q}`); if (again.ok) { rows = again.j.rows; paintResults(); count.textContent = said(again.j); } }
}
main.addEventListener('input', (e) => {
  if (!(e.target as HTMLElement).closest('#filters')) return;
  clearTimeout(timer); timer = window.setTimeout(() => void search(), 180);
});

// ---------- apply: one machine (src/live/machines.ts) owns where an application stands ----------
// The page draws its snapshot; the record (through the bridge) decides each step, never this browser's memory.
let applying: ReturnType<typeof createActor<typeof applyMachine>> | null = null, week = 0, pendingTab: Window | null = null;
const applyPorts: ApplyPorts = {
  async load(url) {
    const e = encodeURIComponent(url);
    const [job, st] = await Promise.all([req(`/api/job?url=${e}`), req(`/api/run/status?url=${e}`)]);
    if (!job.ok) return null;
    return { row: job.j.row, pack: job.j.pack, run: st.ok ? st.j.run : '', record: st.ok ? st.j : { started: false, opened: false, sent: false, sentOn: null, due: null } };
  },
  async open(url, hasPack) {
    // No answers yet: make them ready first (from confirmed facts only). If that fails, the page still opens.
    let pack: unknown = null;
    if (!hasPack) { const d = await req('/api/draft', { url }); if (d.ok) { const j = await req(`/api/job?url=${encodeURIComponent(url)}`); if (j.ok) pack = j.j.pack; void refreshSetup(); } }
    const p = await req('/api/run/prepare', { url });
    const problem = prepareProblem(p.ok ? p.j : { error: p.j.error }, url, null);
    if (problem) return { ok: false, problem };
    const job = await req(`/api/job?url=${encodeURIComponent(url)}`);
    if (p.j.sent) return { ok: true, run: p.j.run, pack, target: webUrl(job.j?.row?.url), sent: true };
    const r = await req('/api/run/apply', { run: p.j.run });
    if (!r.ok) return { ok: false, problem: `The job page could not be opened from here (${r.j.error ?? 'no answer'}). Nothing was changed.` };
    return { ok: true, run: p.j.run, pack, target: webUrl(r.j.url) ?? webUrl(job.j?.row?.url), sent: false };
  },
  async send(run) {
    const r = await req('/api/run/submitted', { run, by: 'you' });
    if (!r.ok) return { ok: false, problem: `That was not written down: ${r.j.error ?? 'no answer from the app'}. Nothing was changed.` };
    return { ok: true, record: r.j };
  },
};
function startApply(url: string) {
  applying?.stop(); week = 0;
  const a = createActor(applyMachine, { input: { url, ports: applyPorts } });
  let was = '';
  a.subscribe((snap) => {
    const place = snap.value as ApplyPlace, c = snap.context;
    // The tab opened inside his tap is pointed at their page once the record says it is open; closed if not.
    if (pendingTab && (place === 'waiting' || place === 'sent') && c.target) { pendingTab.opener = null; pendingTab.location.replace(c.target); pendingTab = null; }
    else if (pendingTab && place === 'ready') { pendingTab.close(); pendingTab = null; }
    if (place === 'sent' && was === 'sending') { mood.send({ type: 'sent' }); void refreshLive().then(() => { week = pulse(live.applications ?? [], live.today).sentWeek; say(week > 1 ? `Sent! That makes ${week} this week. Proud of you.` : 'Sent! Your first this week. Well done.'); if (applying === a) render(); }); }
    was = place;
    if (applying === a && parseRoute(location.hash).name === 'apply') render();
  });
  applying = a; a.start();
}
function applyingView(): V.Applying | null {
  if (!applying) return null;
  const snap = applying.getSnapshot(), place = snap.value as ApplyPlace, c = snap.context;
  if (place === 'loading' && !c.row) return null;
  return { url: c.url, row: c.row as Posting | null, pack: c.pack as V.Applying['pack'], today: live.today, opened: ['waiting', 'sending', 'sent'].includes(place), sent: place === 'sent',
    due: c.due, followups: '', problem: c.problem || (place === 'missing' ? 'It may have closed or been removed.' : ''), busy: place === 'opening' ? 'open' : place === 'sending' ? 'sent' : '', week };
}
function act(name: string) {
  if (!applying) return;
  if (name === 'open') { pendingTab = window.open('about:blank', '_blank'); if (!pendingTab) { /* the record still moves; the link is on the page */ } applying.send({ type: 'open' }); return; }
  if (name === 'sent') applying.send({ type: 'sent' });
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
  if (t.id === 'more') return openSheet(V.moreMenu(screen, agent, { on: hints !== 'off', says: extraWords('Richer hints', hints) }, consent));
  if (d.consent !== undefined) return void setConsent(d.consent);
  if (d.checkSites !== undefined) return void checkSites(t as HTMLButtonElement);
  if (d.menu === 'close') return sheet.close();
  if (d.menu === 'keys') return openSheet(V.keysSheet(screen?.view.screen ?? 'today'));
  if (d.menu === 'fresh') {
    // Reads public job boards (his own pull script) on this computer; nothing about him is sent.
    t.textContent = 'Reading the job boards…'; (t as HTMLButtonElement).disabled = true;
    return void req('/api/refresh', {}).then(async (r) => {
      sheet.close();
      say(r.ok ? r.j.said : `Fresh jobs could not be fetched: ${r.j.error ?? 'no answer'}`, 9000);
      if (r.ok) { await refreshSetup(); const v = await req('/api/view'); if (v.ok) show(v.j); if (!screenOf(route)) location.hash = '#/today'; }
    });
  }
  // Extras: the choice is remembered on this computer; the page starts again so off is exactly the plain page.
  if (d.menu === 'agent' || d.menu === 'hints') { try { localStorage.setItem(EXTRA_KEYS[d.menu], d.to ?? 'off'); } catch { /* cannot be remembered */ } return location.reload(); }
  if (d.menuKeys !== undefined) { sheet.close(); if (!screenOf(route)) location.hash = '#/today'; return void tapKeys(d.menuKeys); }
  if (d.menuCmd !== undefined) { sheet.close(); return command(d.menuCmd); }
  if (d.go) { sheet.close(); location.hash = d.go; return; }
  if (d.row !== undefined) return void openRow(d.id ?? '', Number(d.row));
  if (d.cmd !== undefined) return command(d.cmd);
  if (d.pickAll !== undefined || d.pickNone !== undefined) {
    const sec = d.pickAll ?? d.pickNone;
    for (const i of main.querySelectorAll<HTMLInputElement>(`input[data-pick][data-sec="${CSS.escape(sec!)}"]`)) d.pickAll !== undefined ? ticked.add(i.dataset.pick!) : ticked.delete(i.dataset.pick!);
    return render();
  }
  if (d.confirm !== undefined) return confirmTicked(t as HTMLButtonElement);
  if (d.group !== undefined) { openGroups.has(d.group) ? openGroups.delete(d.group) : openGroups.add(d.group); return render(); }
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
  if (i.dataset?.pick !== undefined) { i.checked ? ticked.add(i.dataset.pick) : ticked.delete(i.dataset.pick); i.closest('.pick-row')?.classList.toggle('off', !i.checked); return pickBar(); }
  if (!kind || !file) return;
  startSaid = 'Reading the file…'; render();
  const r = await req('/api/add', { kind, text: await file.text() });
  startSaid = r.ok ? r.j.said : `That did not work: ${r.j.error ?? 'the file could not be read'}`;
  await Promise.all([refreshSetup(), refreshLive()]);
  if (r.ok && kind === 'jobs') { const v = await req('/api/view'); if (v.ok) screen = v.j; }
  render();
});

// ---------- what the app may do on its own ----------
async function loadConsent() { const r = await req('/api/consent'); if (r.ok) consent = r.j; }
async function setConsent(mode: string) {
  if (mode === 'later') { consentLater = true; return render(); }
  const r = await req('/api/consent', { mode });
  if (sheet.open) sheet.close();
  if (!r.ok) return say(`That did not change: ${r.j.error ?? 'no answer'}`);
  consent = r.j; consentLater = false;
  say(r.j.did?.length ? `${r.j.said} I ${r.j.did.join(' and ')}.` : r.j.said, 7000);
  if (r.j.did?.length) { await refreshSetup(); const v = await req('/api/view'); if (v.ok) show(v.j); }
  render();
}
// Find: asking job sites is the app's own work; without consent it waits for his tap.
async function checkSites(btn: HTMLButtonElement) {
  btn.disabled = true; btn.textContent = 'Asking the job sites…';
  const urls = rows.slice(0, 25).filter((x) => x.status === 'unknown').map((x) => x.url);
  await req('/api/check', { urls, tap: true });
  void search();
}

// ---------- confirm only the rows he ticked ----------
function pickBar() {
  const boxes = [...main.querySelectorAll<HTMLInputElement>('input[data-pick]')], on = boxes.filter((b) => b.checked).length;
  const n = document.getElementById('pick-n'), b = main.querySelector<HTMLButtonElement>('[data-confirm]');
  if (n) n.textContent = String(on);
  if (b) { b.disabled = !on; b.textContent = on ? `Confirm ${on} as true` : 'Choose what is true'; }
}
function confirmTicked(btn: HTMLButtonElement) {
  const ids = [...main.querySelectorAll<HTMLInputElement>('input[data-pick]:checked')].flatMap((i) => (i.dataset.ids ?? '').split(' ').filter(Boolean));
  if (!ids.length) return;
  btn.disabled = true; btn.textContent = 'Confirming…';
  busy = busy.then(async () => {
    const r = await req('/api/command', { text: `:verify-all ${ids.join(' ')}` });
    if (!r.ok) { const v = await req('/api/view'); if (v.ok) show(v.j); return; }
    ticked.clear(); took(r.j);
    mood.send({ type: 'sent' }); say(r.j.screen?.view?.notice?.text ?? 'Confirmed.', 6000);
    void refreshSetup();
  });
}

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
  const [s, , v] = await Promise.all([req('/api/setup'), refreshLive(), req('/api/view'), loadConsent()]);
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
