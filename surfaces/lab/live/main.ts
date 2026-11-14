// Live lab page: search -> pick -> pack -> apply page -> "I submitted it". Every step past search is his tap.
// Talks only to the local bridge (live/server.ts) on 127.0.0.1; the bridge drives `kanithanj serve --loop` / `--agui`.
import { gsap } from 'gsap';
import { parseSse } from '../src/agui';
import { stationsOf, type StationState } from '../src/live/run';
import { ageDays, type Posting } from '../src/live/search';
import type { Pack } from '../src/live/packs';
import { copyable } from '../src/live/copy';
import { prepareProblem } from '../src/live/prepare';
import { mountCharacter } from '../proto/character-rive';
import type { CharState } from '../src/character';

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const api = async (p: string, b?: unknown) => (await fetch(p, b === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })).json();
const still = matchMedia('(prefers-reduced-motion: reduce)');
const ease = (els: Element | Element[] | NodeListOf<Element>) => { if (!still.matches) gsap.fromTo(els, { y: 10, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.4, stagger: 0.03, ease: 'power3.out', clearProps: 'all' }); };

let state: { packs: (Pack & { cvAlt: string[] })[]; past: number; seen: number; companies: number; index: number; today: string } | null = null;
let rows: Posting[] = [];
let cur: { row: Posting; pack: (Pack & { cvAlt?: string[] }) | null; run: string; url: string | null; submitted: boolean; followups: string } | null = null;
let sel = 0;
let notice = ''; // why the last Prepare could not start; shown on the list
const rail = $('#rail'), stage = $('#stage');
const char = document.createElement('div'); char.className = 'character'; rail.before(char);
const character = mountCharacter(char);

function paintRail(st: { name: string; state: StationState }[]) {
  rail.innerHTML = st.map((s) => `<li class="st st-${s.state}"><span>${s.name}</span>${s.state === 'you' ? '<b class="tag tag-you">you</b>' : ''}</li>`).join('');
  const c: CharState = st.some((s) => s.state === 'you') ? 'needs_user' : st.some((s) => s.state === 'running') ? 'working' : st.every((s) => s.state === 'later') ? 'idle' : 'done';
  character.set(c);
}

const fitText = (f: number | null, by?: string | null) => (f === null ? 'fit not scored' : `fit ${f.toFixed(2)}${by ? ` (${by})` : ''}`);
const ageText = (p: string | null) => { const a = ageDays(p, state?.today ?? ''); return a === null ? 'date unknown' : a <= 0 ? 'today' : `${a} d ago`; };

function queue() {
  const packs = state?.packs ?? [];
  return `<header class="now"><p class="tag tag-you">you</p><h2>Pick one to apply to</h2></header>
  ${notice ? `<p class="warn notice" role="alert">${esc(notice)}</p>` : ''}
  <div class="queue">${packs.map((p) => `<article class="pk"><h3>${esc(p.firm)}<small>${esc(p.role)}</small></h3>
    <p class="meta">${p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">posting</a>` : 'no URL'} · ${esc(p.file)} · CV ${p.cv.found ? esc(p.cv.name) : '<b class="warn">missing</b>'}</p>
    <button class="next" data-pack="${esc(p.id)}">Prepare</button></article>`).join('')}</div>
  <p class="hint">${state ? `${state.index} postings indexed · ${state.past} past applications imported (hidden unless you ask)` : ''}</p>`;
}

// Internal notes are shown as a warning but never copied (src/live/copy.ts).
const notesHtml = (n: string[]) => (n.length ? `<small class="warn copy-note">Not copied: ${n.map(esc).join(' · ')}</small>` : '');
function copyRow(label: string, value: string, his: boolean) {
  const c = copyable(value);
  return `<div class="fld${his ? ' his' : ''}"><dt>${esc(label)}</dt><dd>${his ? '<i>yours to fill</i> ' : ''}<span>${esc(value)}</span>${his ? '' : notesHtml(c.notes)}</dd>${his ? '' : `<button class="copy" data-copy="${esc(c.text)}" aria-label="Copy ${esc(label)}">Copy</button>`}</div>`;
}

function packView() {
  const c = cur!, p = c.pack;
  const cvPath = p?.cv.found ? `${p.dir}/${p.cv.name}` : null;
  const step = c.submitted ? 'done' : c.url ? 'submit' : 'open';
  return `<header class="now"><p class="tag tag-you">you</p><h2>${step === 'open' ? 'Open the apply page' : step === 'submit' ? 'Fill it, then press Submit there' : 'Logged. Follow-up is set.'}</h2>
    ${step === 'open' ? '<button class="next" data-act="apply">Open apply page</button>' : step === 'submit' ? '<button class="next" data-act="submitted">I submitted it</button>' : ''}</header>
  <article class="pack"><h3>${esc(c.row.firm)}<small>${esc(c.row.title)}</small></h3>
    <p class="meta"><a href="${esc(c.url ?? c.row.url)}" target="_blank" rel="noopener noreferrer">${esc(c.url ?? c.row.url)}</a> · ${fitText(c.row.fit, c.row.fitBy)} · ${ageText(c.row.posted)} · ${esc(c.row.status)}</p>
    ${p ? `<p class="meta">Pack <code>${esc(p.dir)}/${esc(p.file)}</code> · CV ${cvPath ? `<a href="/api/file?path=${encodeURIComponent(cvPath)}" target="_blank">${esc(p.cv.name)}</a>` : `<b class="warn">${esc(p.cv.name ?? 'none named')} not in this pack folder.</b> Current CVs (SI or AI wording is your call): ${(p.cvAlt ?? []).map((f) => `<a href="/api/file?path=${encodeURIComponent(f)}" target="_blank">${esc(f)}</a>`).join(' · ') || 'none found'}`}</p>` : '<p class="warn">No pack yet.</p>'}
    ${p?.note ? `<section class="note"><h4>Note</h4><pre>${esc(p.note)}</pre>${notesHtml(copyable(p.note).notes)}<button class="copy" data-copy="${esc(copyable(p.note).text)}">Copy note</button></section>` : ''}
    ${p?.fields.length ? `<dl class="fields">${p.fields.map((f) => copyRow(f.label + (f.required ? ' *' : ''), f.value, f.his)).join('')}</dl>` : '<p class="hint">This pack lists no form fields yet; the form decides.</p>'}
    ${c.followups ? `<section class="note"><h4>Follow-ups</h4><pre>${esc(c.followups)}</pre></section>` : ''}
    <p class="hint">kanithanj never submits. Submit is yours, on their site.</p>
    <button class="ghost" data-act="back">Back to the list</button></article>`;
}

function paintStage() { stage.innerHTML = cur ? packView() : queue(); ease(stage.querySelectorAll('.now, .pk, .pack')); }

function paintResults() {
  $('#results').innerHTML = rows.map((r, i) => `<li class="res${i === sel ? ' sel' : ''}" data-i="${i}">
    <div><h4>${esc(r.firm)} <small>${esc(r.title)}</small></h4>
    <p class="meta">${esc(r.location || 'location unknown')} · ${r.workplace} · ${ageText(r.posted)} · <b>${fitText(r.fit, r.fitBy)}</b>${r.status === 'open' ? ' · <span class="ok">open</span>' : ''}${r.past ? ` · <span class="warn">${r.past}</span>` : ''}</p></div>
    <span class="acts"><a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">posting</a>
    ${r.pack ? `<button class="mini" data-prep="${i}">Open pack</button>` : `<button class="mini" data-draft="${i}">Draft pack</button>`}</span></li>`).join('');
}

async function search() {
  const f = new FormData($('#filters') as unknown as HTMLFormElement), q = new URLSearchParams();
  for (const k of ['q', 'maxAge', 'minFit']) q.set(k, String(f.get(k) ?? ''));
  for (const k of ['region', 'workplace', 'role', 'seniority']) q.set(k, f.getAll(k).join(','));
  for (const k of ['undated', 'past']) if (f.get(k)) q.set(k, '1');
  const r = await api(`/api/search?${q}`);
  rows = r.rows; sel = 0;
  $('#count').textContent = `${r.shown} match · ${r.total} indexed · closed and dead postings are dropped`;
  paintResults();
  const open = rows.slice(0, 25).filter((x) => x.status === 'unknown').map((x) => x.url);
  if (open.length) { await api('/api/check', { urls: open }); const again = await api(`/api/search?${q}`); rows = again.rows; $('#count').textContent = `${again.shown} match · ${again.total} indexed · top results checked live`; paintResults(); }
}

// The run as AG-UI frames from `serve --agui` (via the bridge); each step frame carries its core event in rawEvent.
async function refreshRun() {
  if (!cur) return;
  const r = await fetch(`/runs/${cur.run}`, { headers: { accept: 'text/event-stream' } });
  if (!r.ok) return;
  const ev = parseSse(await r.text()).filter((f: any) => f.rawEvent && f.type !== 'STATE_DELTA').map((f: any) => f.rawEvent);
  paintRail(stationsOf(ev));
}

async function prepare(row: Posting, pack: Pack | null) {
  const r = row.url ? await api('/api/run/prepare', { url: row.url }).catch(() => null) : null;
  notice = prepareProblem(r, row.url, pack) ?? '';
  if (notice) { cur = null; paintStage(); return; }
  cur = { row, pack, run: r.run, url: null, submitted: false, followups: '' };
  paintStage(); await refreshRun();
}

stage.addEventListener('click', async (e) => {
  const t = (e.target as HTMLElement).closest('button'); if (!t) return;
  if (t.dataset.copy !== undefined) { await navigator.clipboard?.writeText(t.dataset.copy); const was = t.textContent; t.textContent = 'Copied'; setTimeout(() => (t.textContent = was), 1200); return; }
  if (t.dataset.pack) {
    const p = state!.packs.find((x) => x.id === t.dataset.pack)!;
    const row: Posting = rows.find((x) => x.pack === p.id) ?? { url: p.url!, key: '', firm: p.firm, title: p.role, location: '', region: null, workplace: 'onsite', posted: null, fit: null, fitBy: null, gates: null, role: 'other', seniority: 'mid', sources: ['pack'], status: 'unknown', past: null, pack: p.id };
    return prepare(row, p);
  }
  if (t.dataset.act === 'apply' && cur) { const r = await api('/api/run/apply', { run: cur.run }); cur.url = r.url ?? cur.row.url; window.open(cur.url!, '_blank', 'noopener'); paintStage(); return refreshRun(); }
  if (t.dataset.act === 'submitted' && cur) { const r = await api('/api/run/submitted', { run: cur.run, by: 'you' }); cur.submitted = true; cur.followups = r.followups?.ok ?? ''; paintStage(); return refreshRun(); }
  if (t.dataset.act === 'back') { cur = null; notice = ''; paintRail(stationsOf([])); paintStage(); }
});

$('#results').addEventListener('click', async (e) => {
  const t = (e.target as HTMLElement).closest('button'); if (!t) return;
  const r = rows[Number(t.dataset.prep ?? t.dataset.draft)];
  if (t.dataset.draft !== undefined) { t.textContent = 'Drafting…'; await api('/api/draft', { url: r.url }); await load(); }
  const pack = state!.packs.find((p) => p.url && rows.find((x) => x.url === r.url)?.pack === p.id) ?? state!.packs.find((p) => p.url === r.url) ?? null;
  await prepare(r, pack);
  scrollTo({ top: 0, behavior: still.matches ? 'auto' : 'smooth' });
});

let timer = 0;
$('#filters').addEventListener('input', () => { clearTimeout(timer); timer = window.setTimeout(search, 180); });
addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement).matches('input, select, textarea')) { if (e.key === 'Escape') (e.target as HTMLElement).blur(); return; }
  if (e.key === '/') { e.preventDefault(); $('#q').focus(); }
  if (e.key === 'j' || e.key === 'k') { sel = Math.max(0, Math.min(rows.length - 1, sel + (e.key === 'j' ? 1 : -1))); paintResults(); document.querySelector('.res.sel')?.scrollIntoView({ block: 'nearest' }); }
  if (e.key === 'Enter' && rows[sel]) document.querySelector<HTMLButtonElement>(`.res.sel button`)?.click();
});

async function load() { state = await api('/api/state'); await search(); }
paintRail(stationsOf([])); load().then(paintStage);

// Optional SI agent surface (WebMCP): off unless he opts in with ?agent=on. Search only on this page; see live/enhance.ts.
const port = { view: () => fetch('/api/view').then((r) => r.json()), keys: async () => { throw new Error('not on this page'); }, search: (q: URLSearchParams) => api(`/api/search?${q}`) };
import('./enhance').then(({ enhance }) => enhance('index', port, document.querySelector<HTMLElement>('.brand')!)).catch(() => {});
