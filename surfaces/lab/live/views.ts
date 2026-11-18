// What each place in the app looks like: data in, HTML text out. No requests and no state here; the words come from
// src/app/words.ts and every number from the core. Buttons carry data-* names; live/app.ts listens for them.
import type { Screen, Row, Claim } from '../src/today/today';
import { said } from '../src/today/today';
import { jobCard, reason, coverage, requirement, listHead, fact, empty, startSteps, applySteps, note, cv, shortcuts, ago, greeting, pulse, factsMeter, weekDots, kaniSays, groupFacts, foundIn, groupStatus, outOfOrder, isSkillFact, activityLines, type Setup, type Activity, type Empty } from '../src/app/words';
import type { Posting } from '../src/live/search';
import type { Pack } from '../src/live/packs';
import type { AppRow } from '../src/live/applications';
import { copyable } from '../src/live/copy';
import { ageDays } from '../src/live/search';
import { hashOf, webUrl } from '../src/app/route';

export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const chip = (f: { text: string; tone: string }) => `<span class="chip ${f.tone}">${esc(f.text)}</span>`;
const applyHref = (url: string) => esc(hashOf({ name: 'apply', url }));
// A link to the job post, only when its address is a web address.
const out = (url: string, label: string, cls = 'btn') => (webUrl(url) ? `<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${label} ↗</a>` : '');

function emptyCard(e: Empty): string {
  const a = e.action;
  const btn = !a ? '' : a.go ? `<a class="btn primary" href="${esc(a.go)}">${esc(a.label)}</a>` : `<button class="primary" data-keys="${esc(a.keys)}" data-k="empty">${esc(a.label)}</button>`;
  return `<section class="card empty"><h2>${esc(e.title)}</h2><p>${esc(e.text)}</p>${btn ? `<div class="row">${btn}</div>` : ''}</section>`;
}

// The core's last outcome in plain words, with Undo only when undo would work.
function saidLine(s: Screen): string {
  const n = said(s.view);
  return `<div id="said" role="status" aria-live="polite">${n ? `<p class="said"><span>${esc(n.text)}</span>${n.undo ? '<button data-keys="u" data-k="undo">Undo</button>' : ''}</p>` : ''}</div>`;
}
// While he types a filter or a command by keyboard, show what the core has so far.
function typing(s: Screen): string {
  const v = s.view;
  if (v.mode === 'search') return `<p class="keys" role="status">Filter: <b>${esc(v.pending)}</b>▏ Press Enter to keep it, Esc to clear.</p>`;
  if (v.mode === 'cmdline') return `<p class="keys" role="status">Command: <b>${esc(v.pending)}</b>▏ Press Enter to run it, Esc to cancel.</p>`;
  return '';
}
const filterBox = (s: Screen, label: string) => `<form class="filter" data-form="filter" role="search"><label class="sr" for="flt">${label}</label><input id="flt" type="search" name="q" value="${esc(s.view.query)}" placeholder="${label}" autocomplete="off" data-k="flt"><button data-k="flt-go">Filter</button></form>`;

// A score as a ring that fills to its value (the number is the score; the ring only draws it).
const ring = (score: number, big = false) => `<span class="ring${big ? ' big' : ''}" style="--p:${Math.max(0, Math.min(100, score))}" aria-hidden="true"></span>`;
// While the first answer is on its way: the shape of what is coming, not an empty page.
export const loading = (n = 4) => `<div class="skeleton" aria-busy="true" aria-label="Opening"><div class="sk sk-h"></div>${'<div class="sk sk-card"></div>'.repeat(n)}</div>`;

// ---------- Today ----------
function jobDetail(r: Row, s: Screen): string {
  const c = jobCard(r), cov = coverage(r.match), un = r.match.unconfirmed?.[0];
  const reqs = r.match.items.map((i) => { const q = requirement(i); return `<li><div class="top-line"><span class="kind">${esc(q.kind)}</span>${chip({ text: q.state, tone: q.tone })}</div><p>${esc(q.text)}</p>${q.notes.length ? `<p class="small quiet">${q.notes.map(esc).join(' · ')}</p>` : ''}</li>`; }).join('');
  return `<article class="card detail" aria-labelledby="dt">
    <button class="link back" data-keys="h" data-k="back">← Back to the list</button>
    <div><h2 id="dt">${esc(c.title)}</h2><p class="quiet">${esc(c.firm)} · ${esc(r.location || c.place)} · ${esc(c.posted)}</p></div>
    <div class="scoreline">${ring(c.score, true)}<b>${c.score}</b><span>out of 100</span><button class="link" data-keys="w" aria-expanded="${s.view.why}" aria-controls="why" data-k="why">${s.view.why ? 'Hide how it adds up' : 'How this score adds up'}</button></div>
    ${s.view.why ? `<ul class="why" id="why">${r.reasons.map((x) => { const p = reason(x); return `<li><b>${esc(p.points)}</b><span>${esc(p.text)}</span></li>`; }).join('')}</ul>` : ''}
    ${un ? `<div class="note-line ask"><span>Is this true about you? <b>${esc(un.skill)}</b></span><button data-cmd=":verify-skill ${esc(un.skill)}" data-k="skill-yes">Yes, I use ${esc(un.skill)}</button></div>` : ''}
    <p class="note-line ${cov.tone}">${esc(cov.text)}</p>
    ${r.pending.length ? `<p class="small quiet">Not known yet: ${r.pending.map(esc).join('; ')}.</p>` : ''}
    ${reqs ? `<h3>What the job asks for</h3><ol class="reqs">${reqs}</ol>` : ''}
    <div class="acts"><a class="btn primary big" href="${applyHref(r.url)}" data-k="start">Start application</a>${out(r.url, 'Read the job post')}</div>
  </article>`;
}

type Welcome = { apps: AppRow[]; hour: number };
// His week as seven dots, lit from send dates in the record.
function week(apps: AppRow[], today: string): string {
  const w = weekDots(apps, today), n = w.reduce((a, d) => a + d.sent, 0);
  return `<figure class="week" aria-label="${n} sent in the last seven days"><ol>${w.map((d) => `<li data-sent="${Math.min(d.sent, 3)}"${d.label === 'Today' ? ' data-today' : ''}><span class="pip" aria-hidden="true"></span><small>${esc(d.label)}</small></li>`).join('')}</ol><figcaption>${n ? `${n} sent this week` : 'Your week'}</figcaption></figure>`;
}
// Today's best match, large: the first job of the core's list, with its strongest reasons.
function spotlight(it: Screen['items'][number], today: string, at = 0): string {
  const r = it.row as Row, c = jobCard(r);
  const why = r.reasons.map(reason).filter((x) => x.points.startsWith('+') && x.points !== '+0').slice(0, 3);
  return `<section class="spotlight" aria-label="Your best match today"><p class="eyebrow">Best match today</p>
    <div class="spot-main">${`<span class="score big">${ring(c.score, false)}<b data-count="${c.score}">${c.score}</b><small>of 100</small></span>`}
      <div class="spot-what"><h2>${esc(c.title)}</h2><p>${esc(c.firm)} · ${esc(c.place)} · ${esc(c.posted)}</p>
      ${why.length ? `<ul class="spot-why">${why.map((x) => `<li><b>${esc(x.points)}</b> ${esc(x.text)}</li>`).join('')}</ul>` : ''}</div></div>
    <div class="row"><a class="btn primary big" href="${applyHref(r.url)}">Start application</a><button class="ghost" data-row="${at}" data-id="${esc(it.id)}" data-k="spot-why">See why it fits</button></div></section>`;
}
export function todayView(s: Screen, setup: Setup, today: string, w: Welcome = { apps: [], hour: 12 }): string {
  const head = listHead(s.meta, today), p = pulse(w.apps, today);
  // A job the record says is sent is never "today's best match" again.
  const sent = new Set(w.apps.filter((a) => a.state.sent && a.url).map((a) => a.url));
  // The best match is the highest score now (a yes can move scores after the list was built), not sent yet.
  const bestAt = s.view.query ? -1 : s.items.reduce((b, it, i) => (sent.has((it.row as Row).url) || (b >= 0 && (s.items[b].row as Row).score >= (it.row as Row).score) ? b : i), -1);
  const moved = outOfOrder(s.items.map((it) => (it.row as Row).score));
  const best = bestAt >= 0 ? jobCard(s.items[bestAt].row as Row) : null;
  const follow = p.due.map((a) => `<li><a class="follow" href="${applyHref(a.url!)}"><span class="dot" aria-hidden="true"></span><span><b>Follow up with ${esc(a.firm)}</b><span class="small quiet">${esc(a.role)} · sent ${esc(a.state.sentOn ?? '')}, follow-up due ${esc(a.state.due!)}</span></span><span aria-hidden="true">→</span></a></li>`).join('');
  const top = `<header class="hero"><div class="hero-text"><p class="eyebrow">${esc(greeting(w.hour))}</p><h1>Today</h1>
    <p class="lead">${esc(best ? p.line : kaniSays(p, null, w.hour, setup.listBuilt ? 0 : setup.jobs))}</p>
    <p class="quiet small"><span class="live" aria-hidden="true"></span>${esc(head.text)}${moved ? ' · scores changed with your answers' : ''} · <button class="link inline" data-keys="R" data-k="refresh">${head.stale ? 'Build today’s list' : moved ? 'Refresh to re-sort' : 'Refresh'}</button></p></div>
    ${week(w.apps, today)}</header>${follow ? `<ol class="follows">${follow}</ol>` : ''}${saidLine(s)}${typing(s)}`;
  if (!s.items.length) return `${top}${emptyCard(empty('today', s.view.query, setup))}`;
  const list = s.items.map((it, i) => {
    const c = jobCard(it.row as Row), done = sent.has((it.row as Row).url);
    if (done) c.flags = [{ text: 'Sent', tone: 'good' }, ...c.flags];
    return `<li style="--i:${Math.min(i, 12)}"><button class="job" data-row="${i}" data-id="${esc(it.id)}" data-k="row-${i}"${i === s.view.cursor ? ' aria-current="true"' : ''}><span class="score">${ring(c.score)}<b data-count="${c.score}">${c.score}</b><small class="sr"> of 100</small></span><span class="what"><strong>${esc(c.title)}</strong><span>${esc(c.firm)} · ${esc(c.place)}</span><span class="small quiet">${esc(c.posted)}</span>${c.flags.length ? `<span class="flags">${c.flags.map(chip).join('')}</span>` : ''}</span></button></li>`;
  }).join('');
  const d = s.detail && 'match' in s.detail ? jobDetail(s.detail as Row, s) : `<section class="card detail empty"><h2>Pick a job</h2><p>Tap a job to see why it scored what it did, and to start applying.</p></section>`;
  const spot = !s.view.open && bestAt >= 0 ? spotlight(s.items[bestAt], today, bestAt) : '';
  return `${top}${spot}<div class="tools">${filterBox(s, 'Filter today’s jobs')}</div><div class="split"${s.view.open ? ' data-open' : ''}><ol class="list" aria-label="Today’s jobs, best first">${list}</ol>${d}</div>`;
}

// ---------- Facts ----------
// Fact buttons name the fact by its id (an ex command), never by its place in the list: the list can change under a
// tap (a re-sort, another tab, a quick second tap), and a place would then point at a different fact.
const ACT: Record<string, [string, string]> = { yes: ['verify', 'Yes, true'], no: ['reject', 'Not true'], reopen: ['reopen', 'Check again'] };
// ---------- To check: he chooses what is true ----------
// Everything waiting, in a few calm sections, one row per thing (a skill once, a role once). Nothing starts ticked.
// He ticks what is true and confirms only that. Unticked rows wait. "Not true" (final) and "Fix" stay on each row
// and still ask first. "Tick all" is a choice for one section; it never runs as the page opens.
type Card = (it: Screen['items'][number], i: number) => string;
const SECTIONS: [string, string][] = [['roles', 'Your roles'], ['skills', 'Skills'], ['projects', 'Projects'], ['cv', 'From your CV'], ['other', 'Other facts'], ['more', 'More evidence for skills you already confirmed']];
function review(s: Screen, groups: ReturnType<typeof groupFacts<Screen['items'][number]>>, sure: Set<string>, card: Card, fixing: string | null, open: Set<string>, ticked: Set<string>): string {
  type Row = { key: string; sec: string; ids: string[]; title: string; sub: string; extra: string };
  const rows: Row[] = groups.map((g) => {
    if (g.type === 'one') {
      const c = g.item.row as Claim, f = fact(c);
      const sec = c.id.startsWith('role:') ? 'roles' : isSkillFact(c) ? (sure.has(c.value.trim().toLowerCase()) ? 'more' : 'skills') : c.predicate === 'repo' || c.id.startsWith('project:') ? 'projects' : c.id.startsWith('cv:') ? 'cv' : 'other';
      const extra = fixing === c.id ? card(g.item, g.at)
        : `<button class="mini" data-fix="${esc(c.id)}">Fix</button><button class="mini" data-cmd=":reject ${esc(c.id)}">Not true</button>`;
      return { key: c.id, sec, ids: [c.id], title: f.title, sub: `${f.kind} · ${f.quote ? `“${f.quote.slice(0, 90)}${f.quote.length > 90 ? '…' : ''}”` : f.from}`, extra };
    }
    const claims = g.items.map((x) => x.item.row as Claim), shown = open.has(g.key);
    const copies = shown ? `<ol class="facts copies">${g.items.map((x) => card(x.item, x.at)).join('')}</ol>` : '';
    if (g.type === 'role') return { key: g.key, sec: 'roles', ids: claims.map((c) => c.id), title: g.name, sub: claims[0]?.evidence[0]?.locator ? `From ${claims[0].evidence[0].locator}` : 'Role', extra: `<button class="mini" data-group="${esc(g.key)}" aria-expanded="${shown}">${shown ? 'Hide parts' : 'Fix a part'}</button>${copies}` };
    const more = sure.has(g.key);
    return { key: `skill:${g.key}`, sec: more ? 'more' : 'skills', ids: claims.map((c) => c.id), title: g.name, sub: more ? `Already confirmed, so it counts · ${foundIn(claims)}` : foundIn(claims), extra: `<button class="mini" data-group="${esc(g.key)}" aria-expanded="${shown}">${shown ? 'Hide' : `See ${g.items.length}`}</button>${copies}` };
  });
  const chosen = rows.filter((r) => ticked.has(r.key)), n = chosen.length;
  const secs = SECTIONS.map(([id, name]) => {
    const rs = rows.filter((r) => r.sec === id); if (!rs.length) return '';
    return `<section class="review-sec"><header><h2>${esc(name)} <small>${rs.length}</small></h2><span class="row"><button class="mini" data-pick-all="${id}">Tick all</button><button class="mini" data-pick-none="${id}">Untick all</button></span></header>
      <ol class="picks">${rs.map((r, i) => {
        const on = ticked.has(r.key);
        return `<li class="pick-row${on ? '' : ' off'}" style="--i:${Math.min(i, 14)}"><label><input type="checkbox" data-pick="${esc(r.key)}" data-sec="${id}" data-ids="${esc(r.ids.join(' '))}"${on ? ' checked' : ''}><span class="tick-box" aria-hidden="true"></span><span class="t"><b>${esc(r.title)}</b><small>${esc(r.sub)}</small></span></label><span class="more">${r.extra}</span></li>`;
      }).join('')}</ol></section>`;
  }).join('');
  const asks = rows.filter((r) => r.sec !== 'more').length, extra = rows.length - asks;
  const lead = asks
    ? `${asks} ${asks === 1 ? 'thing needs' : 'things need'} your answer${extra ? `, plus ${extra} more ${extra === 1 ? 'piece' : 'pieces'} of evidence for skills you already confirmed` : ''}. Tick only what is true. Nothing is confirmed until you do.`
    : `Only more evidence for skills you already confirmed is left (${extra}). Tick only what is true, or leave it.`;
  return `<p class="lead">${lead}</p>
    ${saidLine(s)}${secs}
    <div class="confirm-bar" role="region" aria-label="Confirm"><p><b id="pick-n">${n}</b> of ${rows.length} ticked<span class="quiet"> · unticked ones wait here for later</span></p>
    <button class="primary big" data-confirm${n ? '' : ' disabled'} data-k="confirm">${n ? `Confirm ${n} as true` : 'Choose what is true'}</button></div>`;
}

export function factsView(s: Screen, setup: Setup, fixing: string | null, open: Set<string> = new Set(), ticked: Set<string> = new Set()): string {
  const all = s.view.screen === 'profile', toCheck = setup.answer ?? setup.facts.check ?? 0, m = factsMeter(setup.facts);
  const meter = m.total ? `<div class="meter" role="img" aria-label="${esc(m.text)}"><span style="--p:${Math.round((m.done / m.total) * 100)}"></span></div><p class="small quiet">${esc(m.text)}</p>` : '';
  const top = `<header class="head"><h1>Your facts</h1><p class="quiet">Only facts you confirm count towards a job’s score or go into an answer. Nothing is deleted.</p>${meter}</header>
    <nav class="tabs" aria-label="Which facts"><a href="#/facts"${all ? '' : ' aria-current="page"'}>To check${toCheck ? ` <span class="chip ask">${toCheck}</span>` : ''}</a><a href="#/facts/all"${all ? ' aria-current="page"' : ''}>All facts</a></nav>${saidLine(s)}${typing(s)}`;
  if (!s.items.length) return `${top}${emptyCard(empty(s.view.screen, s.view.query, setup))}`;
  // Copies of one skill (every project that uses it, the CV, LinkedIn) are one card with one yes; "Show each" lists
  // the copies, each with its own "Not true" (final, so it stays specific).
  const card = (it: Screen['items'][number], i: number) => {
    const c = it.row as Claim, f = fact(c);
    const acts = fixing === c.id
      ? `<form class="fix" data-form="fix" data-id="${esc(c.id)}"><label for="fx">The right wording</label><input id="fx" type="text" name="value" value="${esc(c.value)}" autocomplete="off" data-k="fx"><div class="row"><button class="primary" data-k="fx-save">Save my wording</button><button type="button" data-fix="" data-k="fx-cancel">Cancel</button></div></form>`
      : f.actions.length ? `<div class="row">${f.actions.map((a) => a === 'fix' ? `<button data-fix="${esc(c.id)}" data-k="fix-${i}">Fix the wording</button>` : `<button${a === 'yes' ? ' class="primary"' : ''} data-cmd=":${ACT[a][0]} ${esc(c.id)}" data-k="${a}-${i}">${ACT[a][1]}</button>`).join('')}</div>` : '';
    return `<li style="--i:${Math.min(i, 12)}" class="fact${f.actions.length ? '' : ' done'}"${i === s.view.cursor ? ' aria-current="true"' : ''}><div class="top-line"><span class="small quiet">${esc(f.kind)}</span>${chip({ text: f.status, tone: f.tone })}</div><h3>${esc(f.title)}</h3>${f.quote ? `<blockquote>“${esc(f.quote)}”<br><span class="small">Source: ${esc(f.from)}</span></blockquote>` : `<p class="small quiet">${esc(f.from)}</p>`}${acts}</li>`;
  };
  const sure = new Set(setup.confirmed ?? []);
  if (!all) return `${top}${review(s, groupFacts(s.items), sure, card, fixing, open, ticked)}`;
  // On "To check", skills already confirmed elsewhere go last: their copies add evidence, they are not new questions.
  const groups = groupFacts(s.items, all), later = (g: (typeof groups)[number]) => (!all && g.type === 'skill' && sure.has(g.key) ? 1 : 0);
  const cards = [...groups].sort((a, b) => later(a) - later(b)).map((g) => {
    if (g.type === 'one') return card(g.item, g.at);
    const claims = g.items.map((x) => x.item.row as Claim), shown = open.has(g.key), here = g.items.some((x) => x.at === s.view.cursor);
    const waiting = claims.some((c) => c.status === 'check');
    if (g.type === 'role') {
      const quote = claims[0]?.evidence[0];
      return `<li class="fact group"${here ? ' aria-current="true"' : ''}><div class="top-line"><span class="small quiet">Role</span>${chip(waiting ? { text: 'Waiting for your answer', tone: 'ask' } : { text: groupStatus(claims), tone: 'good' })}</div>
      <h3>${esc(g.name)}</h3>${quote ? `<blockquote>“${esc(quote.quote)}”<br><span class="small">Source: ${esc(quote.locator)}</span></blockquote>` : ''}
      <div class="row">${waiting ? `<button class="primary" data-cmd=":verify-role ${esc(g.key)}" data-k="role-${esc(g.key)}">Yes, all true</button>` : ''}<button data-group="${esc(g.key)}" aria-expanded="${shown}" data-k="each-${esc(g.key)}">${shown ? 'Hide the details' : 'Fix one part'}</button></div>
      ${shown ? `<ol class="facts copies">${g.items.map((x) => card(x.item, x.at)).join('')}</ol>` : ''}</li>`;
    }
    return `<li class="fact group"${here ? ' aria-current="true"' : ''}><div class="top-line"><span class="small quiet">Skill</span>${chip(waiting ? { text: 'Waiting for your answer', tone: 'ask' } : { text: groupStatus(claims), tone: 'good' })}</div>
      <h3>${esc(g.name)}</h3><p class="small quiet">${!all && sure.has(g.key) ? `You already confirmed ${esc(g.name)}, so it counts. These ${g.items.length} add more evidence. ` : ''}${esc(foundIn(claims))}${all ? ` · ${esc(groupStatus(claims))}` : ''}</p>
      <div class="row">${waiting ? `<button class="${!all && sure.has(g.key) ? '' : 'primary'}" data-cmd=":verify-skill ${esc(g.name)}" data-k="skill-${esc(g.key)}">${!all && sure.has(g.key) ? `Add these ${g.items.length} too` : `Yes, I use ${esc(g.name)}`}</button>` : ''}
      <button data-group="${esc(g.key)}" aria-expanded="${shown}" data-k="each-${esc(g.key)}">${shown ? 'Hide the copies' : `Show each (${g.items.length})`}</button></div>
      ${shown ? `<ol class="facts copies">${g.items.map((x) => card(x.item, x.at)).join('')}</ol>` : ''}</li>`;
  }).join('');

  return `${top}<div class="tools">${filterBox(s, 'Filter these facts')}</div><ol class="facts">${cards}</ol>`;
}

// ---------- Find ----------
const PLACE: Record<string, string> = { remote: 'Remote', hybrid: 'Part remote', onsite: 'On site' };
// No number here: the one score lives on the Today list, where its reasons are. A job on that list just says so.
export function resultRows(rows: Posting[], today: string, onToday: Set<string>): string {
  return rows.map((r) => {
    const a = ageDays(r.posted, today);
    const flags = [r.status === 'open' ? chip({ text: 'Still open', tone: 'good' }) : '', r.past ? chip({ text: r.past === 'applied' ? 'You applied before' : 'They said no before', tone: 'plain' }) : '',
      onToday.has(r.url) ? chip({ text: 'On today’s list', tone: 'plain' }) : '', r.pack ? chip({ text: 'Answers ready', tone: 'good' }) : ''].join('');
    return `<li class="res"><div class="what"><strong>${esc(r.title)}</strong><span>${esc(r.firm)} · ${esc(r.location || 'place not given')} · ${PLACE[r.workplace] ?? esc(r.workplace)}</span><span class="small quiet">Posted ${ago(a)}</span>${flags ? `<span class="flags">${flags}</span>` : ''}</div>
      <div class="row">${out(r.url, 'Job post')}<a class="btn primary" href="${applyHref(r.url)}">${r.pack ? 'Continue' : 'Apply'}</a></div></li>`;
  }).join('');
}
const pick = (name: string, value: string, label: string, on = false) => `<label class="pick"><input type="checkbox" name="${name}" value="${value}"${on ? ' checked' : ''}><span>${label}</span></label>`;
export function findView(): string {
  return `<header class="head"><h1>Find a job</h1><p class="quiet">Every open job in your list. Jobs that have closed are left out.</p></header>
  <form id="filters" class="filters" autocomplete="off" role="search">
    <label class="sr" for="q">Search by company, job title or place</label><input id="q" name="q" type="search" placeholder="Search by company, job title or place" data-k="q">
    <details><summary>More filters</summary><div class="more-filters">
    <fieldset><legend>Where</legend>${pick('region', 'SE', 'Sweden', true)}${pick('region', 'EU', 'Europe', true)}${pick('region', 'US', 'United States')}${pick('workplace', 'remote', 'Remote', true)}${pick('workplace', 'hybrid', 'Part remote', true)}${pick('workplace', 'onsite', 'On site', true)}</fieldset>
    <fieldset><legend>Kind of work</legend>${pick('role', 'fullstack', 'Full-stack')}${pick('role', 'frontend', 'Frontend')}${pick('role', 'backend', 'Backend')}${pick('role', 'platform', 'Platform')}${pick('role', 'fde', 'Customer-facing engineer')}${pick('role', 'applied', 'Applied SI')}</fieldset>
    <fieldset><legend>Level</legend>${pick('seniority', 'mid', 'Mid')}${pick('seniority', 'senior', 'Senior')}${pick('seniority', 'staff', 'Staff')}${pick('seniority', 'lead', 'Lead')}</fieldset>
    <fieldset><legend>How new</legend><label for="age" class="sr">Posted within</label><select id="age" name="maxAge"><option value="7">Last 7 days</option><option value="14">Last 14 days</option><option value="21" selected>Last 21 days</option><option value="45">Last 45 days</option><option value="">Any time</option></select>
      ${pick('undated', '1', 'Include jobs with no date')}${pick('past', '1', 'Include jobs I applied to before')}</fieldset></div></details>
  </form>
  <p id="count" class="quiet" role="status"></p><ol id="results" class="results" aria-label="Jobs"></ol>`;
}

// ---------- Applications ----------
export function applicationsView(apps: AppRow[]): string {
  const head = `<header class="head"><h1>Applications</h1><p class="quiet">Every job you started, and where it stands. Sending is always yours, on their site.</p></header>`;
  if (!apps.length) return `${head}${emptyCard({ title: 'No applications started', text: 'Pick a job from today’s list and press Start application. It is kept here, with where it stands.', action: { label: 'See today’s jobs', go: '#/today' } })}`;
  return `${head}<ol class="results">${apps.map((a) => {
    const p = a.pack, st = a.state;
    const flags = [
      st.sent ? chip({ text: 'Sent', tone: 'good' }) : st.started ? chip({ text: 'Started, not sent yet', tone: 'plain' }) : '',
      st.sent && st.due ? chip({ text: `Follow up on ${st.due}`, tone: 'plain' }) : '',
      p ? chip(p.fields.length ? { text: `${p.fields.length} answers ready`, tone: 'good' } : { text: 'No answers yet', tone: 'plain' }) : '',
      p && note(p.note).ready ? chip({ text: 'Note written', tone: 'good' }) : '',
    ].join('');
    return `<li class="res"><div class="what"><strong>${esc(a.role)}</strong><span>${esc(a.firm)}</span><span class="flags">${flags}</span>${a.url ? '' : `<span class="small quiet">This one has no link to its job post, so it cannot be opened from here.</span>`}</div>
    ${a.url ? `<div class="row"><a class="btn${st.sent ? '' : ' primary'}" href="${applyHref(a.url)}">${st.sent ? 'See it' : 'Continue'}</a></div>` : ''}</li>`;
  }).join('')}</ol>`;
}

// ---------- Apply ----------
export interface Applying { week?: number; url: string; row: Posting | null; pack: (Pack & { cvAlt?: string[] }) | null; today: string; opened: boolean; sent: boolean; due: string | null; followups: string; problem: string; busy: string }
function answers(p: Pack & { cvAlt?: string[] }): string {
  const c = cv(p), n = note(p.note), file = (f: string) => `/api/file?path=${encodeURIComponent(f)}`;
  const cvLine = `<p class="note-line${c.ready ? ' good' : ''}">${esc(c.text)}${c.ready ? ` <a class="tapline" href="${file(`${p.dir}/${p.cv.name}`)}" target="_blank">Open it</a>` : (p.cvAlt ?? []).map((f) => ` <a class="tapline" href="${file(f)}" target="_blank">${esc(f)}</a>`).join(' ·')}</p>`;
  const rows = p.fields.map((f, i) => {
    const k = copyable(f.value);
    return f.his ? `<li class="ans yours"><h3>${esc(f.label)}${f.required ? ' (required)' : ''}</h3><p>You type this one yourself on the job page.</p></li>`
      : `<li class="ans"><h3>${esc(f.label)}${f.required ? ' (required)' : ''}</h3><p>${esc(k.text)}</p><button data-copy="${esc(k.text)}" data-k="copy-${i}" aria-label="Copy ${esc(f.label)}">Copy</button></li>`;
  }).join('');
  const letter = n.ready ? `<pre class="letter">${esc(copyable(p.note).text)}</pre><div class="row"><button data-copy="${esc(copyable(p.note).text)}" data-k="copy-note">Copy the note</button></div>` : `<p class="quiet">${esc(n.text)}</p>`;
  return `<section class="card"><h2>Your answers</h2>${cvLine}${rows ? `<ul class="answers">${rows}</ul>` : '<p class="quiet">No answers are saved for this job’s form yet. Fill the form on the job page yourself.</p>'}</section>
    <section class="card"><h2>Note to the hiring team</h2>${letter}</section>`;
}
export function applyView(a: Applying): string {
  const r = a.row;
  const head = `<header class="head"><p><a class="tapline" href="#/today">← Today</a></p><h1>${r ? esc(r.title) : 'This job'}</h1>${r ? `<p class="quiet">${esc(r.firm)} · ${esc(r.location || 'place not given')} · Posted ${ago(ageDays(r.posted, a.today))}</p>` : ''}</header>`;
  if (!r) return `${head}<section class="card empty"><h2>This job is not in your list</h2><p>${esc(a.problem || 'It may have closed or been removed.')}</p><div class="row"><a class="btn primary" href="#/find">Find a job</a></div></section>`;
  const steps = applySteps({ opened: a.opened, sent: a.sent });
  const rail = `<ol class="steps" aria-label="Steps">${steps.map((s) => `<li data-state="${s.state}"${s.state === 'now' ? ' aria-current="step"' : ''}><span>${esc(s.title)}${s.state === 'done' ? '<span class="sr"> (done)</span>' : ''}</span></li>`).join('')}</ol>`;
  const busy = a.busy ? ' disabled' : '';
  const now = a.sent
    ? `<section class="card now sent" aria-live="polite"><span class="burst" aria-hidden="true">${'<i></i>'.repeat(14)}</span><svg class="tick" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 25l9 9 19-20"/></svg><h2>Sent, and written down.</h2><p>${a.due ? `A reminder to follow up is set for ${esc(a.due)}.` : 'It is in your record.'}</p>${a.week ? `<p class="lead">That makes ${a.week === 1 ? 'one' : a.week} in the last seven days. Well done.</p>` : ''}${a.followups ? `<pre class="letter">${esc(a.followups)}</pre>` : ''}<div class="row"><a class="btn primary big" href="#/today">Back to today’s jobs</a></div></section>`
    : a.opened
      ? `<section class="card now"><h2>Did you press Submit on their site?</h2><p class="quiet">${a.pack ? 'Fill their form with the answers below and send it yourself.' : 'Fill their form and send it yourself.'} This app never sends anything for you.</p><div class="row"><button class="primary big" data-act="sent" data-k="sent"${busy}>Yes, I submitted it</button><button data-act="open" data-k="open"${busy}>Open the job page again ↗</button></div></section>`
      : `<section class="card now"><h2>Ready when you are</h2><p class="quiet">${a.pack ? 'Your answers are below.' : 'Your answers are made ready from the facts you confirmed as the page opens.'} Their page opens in a new tab: fill their form, then press Submit there yourself.</p><div class="row"><button class="primary big" data-act="open" data-k="open"${busy}>${a.busy === 'open' ? 'Opening…' : 'Open the job page ↗'}</button></div></section>`;
  return `${head}${rail}${a.problem ? `<p class="said" role="alert">${esc(a.problem)}</p>` : ''}${now}${a.pack && !a.sent ? answers(a.pack) : ''}`;
}

// ---------- First run ----------
export function startView(setup: Setup, saidText: string): string {
  const steps = startSteps(setup);
  const act: Record<string, string> = {
    jobs: setup.canAdd && setup.ownJobs ? `<label class="btn file${steps[0].next ? ' primary' : ''}">Choose a jobs file<input type="file" data-add="jobs" accept=".jsonl,.json,.txt" aria-label="Choose a jobs file"></label>` : '',
    facts: setup.canAdd ? `<label class="btn file${steps[1].next ? ' primary' : ''}">Choose a facts file<input type="file" data-add="facts" accept=".md,.txt" aria-label="Choose a facts file"></label>` : '',
    check: `<a class="btn${steps[2].next ? ' primary' : ''}" href="#/facts">Check my facts</a>`,
  };
  const ready = steps.every((x) => x.done);
  return `<header class="head"><h1>${ready ? 'You are set up' : 'Welcome'}</h1><p class="quiet">This app finds the jobs that fit you best, keeps your answers ready, and leaves pressing Submit to you. Everything stays on this computer.</p></header>
    ${saidText ? `<p class="said" role="status">${esc(saidText)}</p>` : ''}
    <ol class="start">${steps.map((x) => `<li${x.done ? ' data-done' : ''}${x.next ? ' data-next' : ''}><div><h2>${esc(x.title)}${x.done ? '<span class="sr"> (done)</span>' : ''}</h2><p class="quiet">${esc(x.text)}</p>${x.said ? `<p class="small"><b>${esc(x.said)}</b></p>` : ''}${act[x.id] ? `<div class="row">${act[x.id]}</div>` : ''}</div></li>`).join('')}</ol>
    ${setup.jobs > 0 ? '<div class="row"><a class="btn primary big" href="#/today">See today’s jobs</a></div>' : ''}`;
}

// ---------- What changed ----------
export type Consent = { state: 'off' | 'session' | 'trusted'; said: string; version?: string };
type Run = { run: string; firm: string; role: string; events: { at: string; step: string; status: string; by: string }[] };
const STEP: Record<string, string> = { find: 'found', pick: 'picked', why: 'reasons', pack: 'answers', apply: 'job page', confirm: 'sent', followup: 'follow-up' };
const clock = (t: string) => (t ? t.replace('T', ' ').slice(0, 16) : '');
export function activityView(a: (Activity & { runs?: Run[] }) | null, consent: Consent | null): string {
  const head = `<header class="head"><h1>What changed</h1><p class="quiet">Everything that changed, newest first: what you did, what the app did on its own, and what can still be undone. Kept on this computer.</p></header>`;
  if (!a) return `${head}${loading(3)}`;
  const lines = activityLines(a), undoable = a.changes.find((c) => c.state === 'done');
  const top = undoable ? `<section class="card now"><p>Your latest change can still be undone.</p><div class="row"><button class="primary" data-keys="u" data-k="undo-top">Undo it</button></div></section>` : '';
  const timeline = lines.length ? `<ol class="timeline">${lines.slice(0, 80).map((l) => `<li data-who="${l.who === 'You' ? 'you' : l.who === 'The app' ? 'app' : 'agent'}"${l.state === 'undone' ? ' data-undone' : ''}><span class="when">${esc(clock(l.at))}</span><span class="what"><b>${esc(l.who)}</b> ${esc(l.text)}${l.facts > 1 ? ` <span class="small quiet">(${l.facts} facts)</span>` : ''}${l.state === 'undone' ? ' <span class="chip plain">undone</span>' : l.state === 'replaced' ? ' <span class="chip plain">replaced</span>' : ''}</span></li>`).join('')}</ol>` : emptyCard({ title: 'Nothing has changed yet', text: 'When you confirm facts, rebuild today’s list or apply, it shows here.', action: null });
  const runs = (a.runs ?? []).filter((r) => r.events.length).map((r) => `<details class="run"><summary><b>${esc(r.role || r.run)}</b>${r.firm ? ` · ${esc(r.firm)}` : ''} <span class="small quiet">${r.events.length} steps</span></summary>
    <ol class="steps-replay">${r.events.map((e) => `<li data-status="${esc(e.status)}"><span class="when">${esc(clock(e.at))}</span><span>${esc(STEP[e.step] ?? e.step)} · ${esc(e.status.replace('_', ' '))}${e.by === 'human' ? ' · by you' : ''}</span></li>`).join('')}</ol></details>`).join('');
  return `${head}<p class="small quiet">The app working on its own: ${esc(consent?.said ?? '…')}</p>${top}${timeline}${runs ? `<h2>Applications, step by step</h2><div class="runs">${runs}</div>` : ''}`;
}
// Asked while the app may not work on its own: what it would do, in plain words, and three answers.
export function consentCard(c: Consent | null): string {
  if (!c || c.state !== 'off') return '';
  return `<section class="card consent" aria-labelledby="cs"><h2 id="cs">Let kanithanj work on its own?</h2>
    <p>It would build today’s list when you open the app, take in jobs you fetched, and ask job sites which postings are still open. Nothing else: answers, facts and Submit stay yours, and everything shows under What changed.</p>
    <div class="row"><button class="primary" data-consent="start" data-k="cs-start">Yes, for this session</button><button data-consent="enable" data-k="cs-enable">Always, until the next version</button><button class="ghost" data-consent="later" data-k="cs-later">Not now</button></div></section>`;
}

// ---------- More menu and keys ----------
export function moreMenu(screen: Screen | null, agent: { on: boolean; says: string }, hints: { on: boolean; says: string }, consent: Consent | null = null): string {
  const mic = screen?.voice?.mic ?? 'muted', st = consent?.state ?? 'off';
  const own = `<h3>Working on its own</h3><p class="small quiet">${esc(consent?.said ?? 'Off: the app only does what you tap.')}</p><div class="menu">
    ${st === 'off' ? '<button data-consent="start">Start for this session</button><button data-consent="enable">Always, until the next version</button>' : st === 'session' ? '<button data-consent="stop">Stop</button><button data-consent="enable">Always, until the next version</button>' : '<button data-consent="disable">Turn it off</button>'}
    <button data-go="#/activity">What changed (activity)</button></div>`;
  return `<div class="body"><h2 id="sheet-title">More</h2>${own}<h3>Do</h3><div class="menu">
    <button data-menu="fresh">Get fresh jobs from company job boards</button>
    <button data-go="#/start">Add jobs or facts</button>
    <button data-menu-keys="gtR">Rebuild today’s list</button>
    <button data-menu-keys="u">Undo the last change</button>
    <button data-menu-keys="<C-r>">Do it again (redo)</button>
    <button data-menu-cmd="${mic === 'muted' ? ':ptt' : ':mute'}">${mic === 'muted' ? 'Turn on hold-to-talk (voice stays on this computer)' : 'Turn off voice'}</button>
    <button data-menu="keys">Keyboard shortcuts</button></div>
    <h3>Extras</h3><p class="small quiet">Off unless you turn them on. Remembered on this computer. When off, the app is exactly as it is without them.</p>
    <div class="menu">
    <button data-menu="agent" data-to="${agent.on ? 'off' : 'on'}" aria-pressed="${agent.on}">${agent.on ? 'Turn SI agent tools off' : 'Let an SI agent in this browser read Today (it cannot press anything)'}</button>
    <button data-menu="hints" data-to="${hints.on ? 'off' : 'on'}" aria-pressed="${hints.on}">${hints.on ? 'Turn richer hints off' : 'Turn richer hints on (beta)'}</button></div>
    <p class="small quiet">${esc(agent.says)} ${esc(hints.says)}</p>
    <div class="row"><button data-menu="close" class="primary">Close</button></div></div>`;
}
export function keysSheet(screen: Screen['view']['screen']): string {
  return `<div class="body"><h2 id="sheet-title">Keyboard shortcuts</h2><p class="small quiet">Optional. Everything here also has a button on screen.</p><dl class="keytable">${shortcuts(screen).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl><div class="row"><button data-menu="close" class="primary">Close</button></div></div>`;
}
