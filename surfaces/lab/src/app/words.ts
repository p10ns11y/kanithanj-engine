// Plain words for the live app. Pure: what the core and the bridge send in, what a first-time person reads out.
// No number is made here: every figure shown is one the core sent. Wording only, never ranking or scoring.
import type { Claim, Match, Item, Row, Meta, View } from '../today/today';

export type Tone = 'good' | 'ask' | 'plain' | 'done';

export function ago(days: number | null): string {
  if (days === null) return 'date not known';
  if (days <= 0) return 'today';
  return days === 1 ? 'yesterday' : `${days} days ago`;
}
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// A job on the Today list. One number: the core's score out of 100. The flags are counts the core sent.
export interface JobCard { score: number; title: string; firm: string; place: string; posted: string; flags: { text: string; tone: Tone }[] }
export function jobCard(r: Row): JobCard {
  const flags: JobCard['flags'] = [];
  const un = r.match.unconfirmed?.length ?? 0;
  if (un) flags.push({ text: `${plural(un, 'skill needs', 'skills need')} your yes`, tone: 'ask' });
  if (r.match.missing.length) flags.push({ text: `${plural(r.match.missing.length, 'requirement', 'requirements')} not in your facts`, tone: 'plain' });
  return { score: r.score, title: r.title, firm: r.company, place: shortPlace(r.location), posted: `Posted ${ago(r.age_days)}`, flags };
}
// A card names at most two places; a job open in twenty countries says how many more (the detail lists them all).
export function shortPlace(loc: string | null | undefined): string {
  const parts = (loc ?? '').split(/\s*[\/;|]\s*/).map((x) => x.trim()).filter(Boolean);
  if (!parts.length) return 'place not given';
  return parts.length <= 3 ? parts.join(' / ') : `${parts.slice(0, 2).join(' / ')} and ${parts.length - 2} more`;
}

// One line of the score, as the core gave it: "+25 fullstack title" -> points and words.
export function reason(r: string): { points: string; text: string } {
  const m = /^([+-]\d+)\s+(.*)$/.exec(r);
  return m ? { points: m[1], text: m[2] } : { points: '', text: r };
}

// What the requirement list says overall. Good news is never shown as a warning, and nothing is claimed about a
// job post whose requirements could not be read.
export function coverage(m: Match): { text: string; tone: Tone } {
  if (!m.items.length) return { text: 'This job post has no list of requirements we could read, so skills are not counted in its score.', tone: 'plain' };
  const un = m.unconfirmed ?? [];
  if (m.missing.length) return { text: `Not found in your facts: ${m.missing.join(', ')}.`, tone: 'plain' };
  if (un.length) return { text: `Found in your facts but not confirmed yet: ${un.map((u) => u.skill).join(', ')}. They count once you say yes.`, tone: 'ask' };
  return { text: 'Your confirmed facts cover everything this job requires.', tone: 'good' };
}

const CLASS: Record<string, string> = { required: 'Required', nice: 'Nice to have', unclassified: 'Mentioned' };
const ITEM: Record<string, { text: string; tone: Tone }> = {
  covered: { text: 'You have this', tone: 'good' },
  partial: { text: 'Partly covered', tone: 'plain' },
  needs_yes: { text: 'Needs your yes', tone: 'ask' },
  missing: { text: 'Not in your facts', tone: 'plain' },
  unscored: { text: 'Not counted', tone: 'plain' },
};
export function requirement(i: Item): { kind: string; text: string; state: string; tone: Tone; notes: string[] } {
  const s = ITEM[i.status] ?? { text: i.status, tone: 'plain' as Tone };
  const notes = i.covers.map((c) => {
    const st = c.state ?? (c.claim ? 'confirmed' : c.unverified ? 'unconfirmed' : 'not_found');
    if (st === 'confirmed') return `${c.skill}: confirmed`;
    if (st === 'unconfirmed') return `${c.skill}: found, waiting for your yes`;
    return c.alternative ? `${c.skill}: not found, but another one listed here is` : `${c.skill}: not found`;
  });
  if (i.years !== null) notes.push(`${i.years}+ years: ${i.years_ok ? 'met' : 'not met yet'}`);
  return { kind: CLASS[i.class] ?? i.class, text: i.text, state: s.text, tone: s.tone, notes };
}

// The line above the Today list. `stale` is true when the list was built on another day.
export function listHead(m: Meta | null, today: string): { text: string; stale: boolean } {
  if (!m) return { text: 'No list has been built yet.', stale: false };
  const stale = m.as_of !== today;
  return { text: `${m.shown} of ${plural(m.passed_filters, 'job', 'jobs')} that fit, best first · ${stale ? `list from ${m.as_of}` : 'built today'}`, stale };
}

// A fact about the person. The id never shows; the value does. No score: a fact counts only once confirmed.
export type FactAction = 'yes' | 'fix' | 'no' | 'reopen';
export interface Fact { title: string; kind: string; status: string; tone: Tone; from: string; quote: string; actions: FactAction[] }
const KIND: Record<string, string> = { statement: 'From your CV', title: 'Job title', company: 'Company', start: 'Start date', end: 'End date', declared: 'Skill', repo: 'Project', language: 'Skill' };
const STATUS: Record<string, { text: string; tone: Tone; actions: FactAction[] }> = {
  check: { text: 'Waiting for your answer', tone: 'ask', actions: ['yes', 'fix', 'no'] },
  verified: { text: 'Confirmed', tone: 'good', actions: ['reopen', 'fix'] },
  rejected: { text: 'Marked not true', tone: 'done', actions: [] },
  superseded: { text: 'Replaced by your fix', tone: 'done', actions: [] },
};
export function fact(c: Claim): Fact {
  const s = STATUS[c.status] ?? { text: c.status, tone: 'plain' as Tone, actions: [] };
  const ev = c.evidence[0];
  return {
    title: c.value || '(no end date: still going)', kind: c.predicate.startsWith('uses:') ? 'Skill' : KIND[c.predicate] ?? 'Fact',
    status: s.text, tone: s.tone, from: ev ? ev.locator : 'No source on file', quote: ev ? ev.quote : '', actions: s.actions,
  };
}

// What the bridge knows about a first run (GET /api/setup).
export interface Setup { boot?: string; answer?: number; confirmed?: string[]; demo: boolean; jobs: number; facts: Record<string, number>; applications: number; listBuilt: boolean; canAdd: boolean; ownJobs: boolean }
export const factCount = (s: Setup) => Object.values(s.facts).reduce((a, b) => a + b, 0);
export const isNew = (s: Setup) => s.jobs === 0 || factCount(s) === 0;

// An empty list always says why it is empty and what to do next.
export interface Empty { title: string; text: string; action: { label: string; go?: string; keys?: string } | null }
export function empty(screen: View['screen'], query: string, s: Setup): Empty {
  if (query) return { title: `Nothing matches “${query}”`, text: 'The filter hides everything on this list.', action: { label: 'Clear the filter', keys: '/<Esc>' } };
  if (screen === 'today') {
    if (s.jobs === 0) return { title: 'No jobs here yet', text: 'Add a list of jobs and the best ones for you show up here, scored and explained.', action: { label: 'Add jobs', go: '#/start' } };
    if (!s.listBuilt) return { title: 'Today’s list is not built yet', text: `${plural(s.jobs, 'job is', 'jobs are')} waiting to be sorted.`, action: { label: 'Build today’s list', keys: 'R' } };
    return { title: 'No job passed today’s filters', text: 'Jobs older than 30 days or outside your regions are left out of this list. All of them are still under Find.', action: { label: 'Look through all jobs', go: '#/find' } };
  }
  if (factCount(s) === 0) return { title: 'No facts about you yet', text: 'Add your CV facts so jobs can be matched to what you have done. Nothing is used until you confirm it.', action: { label: 'Add your facts', go: '#/start' } };
  if (screen === 'queue') return { title: 'All checked', text: 'Every fact has your answer. Nothing is waiting for you here.', action: { label: 'See today’s jobs', go: '#/today' } };
  return { title: 'Nothing to show', text: 'No facts are stored.', action: null };
}

// First run: three steps, each done or not, from counts the bridge sent. The first one not done is "next".
export interface StartStep { id: 'jobs' | 'facts' | 'check'; title: string; text: string; done: boolean; next: boolean; said: string }
export function startSteps(s: Setup): StartStep[] {
  const facts = factCount(s), checked = facts - (s.facts.check ?? 0);
  const steps: Omit<StartStep, 'next'>[] = [
    { id: 'jobs', title: 'Add jobs', text: 'A file with one job per line. Your job search tool or the person who set this up can give you one.', done: s.jobs > 0, said: s.jobs ? `${plural(s.jobs, 'job', 'jobs')} added` : '' },
    { id: 'facts', title: 'Add facts about you', text: 'A file with your CV facts, one per row, each with where it comes from.', done: facts > 0, said: facts ? `${plural(facts, 'fact', 'facts')} added` : '' },
    { id: 'check', title: 'Say which facts are true', text: 'Only facts you confirm count towards a job’s score or go into an answer.', done: facts > 0 && checked > 0, said: facts ? `${checked} of ${facts} answered` : '' },
  ];
  const next = steps.findIndex((x) => !x.done);
  return steps.map((x, i) => ({ ...x, next: i === next }));
}

// The apply flow as three steps a person recognises. `sent` comes from the core's run; `opened` is this visit's tap.
export type StepState = 'done' | 'now' | 'later';
// Two steps, both his: open their page (answers are made ready on the way, if there are none yet), then send it there.
export function applySteps(a: { opened: boolean; sent: boolean }): { title: string; state: StepState }[] {
  const at = a.sent ? 2 : a.opened ? 1 : 0;
  const st = (i: number): StepState => (i < at ? 'done' : i === at ? 'now' : 'later');
  return [{ title: 'Open the job page', state: st(0) }, { title: 'Send it yourself', state: st(1) }];
}

// A note that only holds a placeholder is not a note.
export function note(text: string): { ready: boolean; text: string } {
  const t = text.trim();
  const ready = t !== '' && !/\[(?:HE WRITES IT|HE FILLS IN|HIS DECISION)\]/i.test(t);
  return { ready, text: ready ? t : 'No note is written for this job yet. A note is optional: write your own on the job page if you want one.' };
}

// The CV line, in words that say what to do.
export function cv(p: { cv: { name: string | null; found: boolean }; cvAlt?: string[] }): { ready: boolean; text: string } {
  if (p.cv.found) return { ready: true, text: `Your CV for this job: ${p.cv.name}` };
  const pick = p.cvAlt?.length ? ' Pick one of your CVs below.' : ' Upload the CV you want on the job page.';
  if (p.cv.name) return { ready: false, text: `The CV named for this job (${p.cv.name}) is not in its folder.${pick}` };
  return { ready: false, text: `No CV is chosen for this job yet.${pick}` };
}

// Keyboard shortcuts, for people who want them. Every one of these also has a button on screen.
export function shortcuts(screen: View['screen']): [string, string][] {
  const move: [string, string][] = [['↓ or j', 'Next item'], ['↑ or k', 'Previous item'], ['Enter', 'Open the item'], ['Esc', 'Close or go back']];
  const places: [string, string][] = [['g then t', 'Go to Today'], ['g then q', 'Go to facts to check'], ['g then p', 'Go to all facts']];
  const always: [string, string][] = [['u', 'Undo the last change'], ['Ctrl + r', 'Do it again'], ['/', 'Filter this list'], ['?', 'Show this list of keys']];
  const here: [string, string][] = screen === 'today'
    ? [['w', 'Show or hide how the score adds up'], ['y', 'Yes to the next skill that needs it'], ['o', 'Open the job post'], ['R', 'Rebuild today’s list']]
    : [['y', 'Yes, this is true'], ['n', 'Not true (asks first)'], ['e', 'Fix the wording (asks first)'], ...(screen === 'profile' ? [['o', 'Move a confirmed fact back to check'] as [string, string]] : [])];
  return [...move, ...here, ...places, ...always];
}

// ---------- the welcome back: true things only ----------
export type Daypart = 'morning' | 'day' | 'evening' | 'night';
export const daypart = (hour: number): Daypart => (hour >= 5 && hour < 12 ? 'morning' : hour >= 12 && hour < 17 ? 'day' : hour >= 17 && hour < 22 ? 'evening' : 'night');
export const greeting = (hour: number) => ({ morning: 'Good morning', day: 'Good afternoon', evening: 'Good evening', night: 'Hello again' })[daypart(hour)];

type AppLike = { url: string | null; firm: string; role: string; state: { sent: boolean; sentOn: string | null; due: string | null } };
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
// What is worth saying when he comes back, from his own record: follow-ups that are due (the oldest first), and how
// many he sent in the last seven days. Nothing is counted that the record does not have.
export function pulse(apps: AppLike[], today: string): { due: AppLike[]; sentWeek: number; line: string } {
  const due = apps.filter((a) => a.state.sent && a.state.due && a.state.due <= today).sort((a, b) => a.state.due!.localeCompare(b.state.due!));
  const sentWeek = apps.filter((a) => a.state.sentOn && daysBetween(a.state.sentOn, today) >= 0 && daysBetween(a.state.sentOn, today) < 7).length;
  const line = due.length ? `${plural(due.length, 'follow-up is', 'follow-ups are')} due.`
    : sentWeek ? `You sent ${plural(sentWeek, 'application', 'applications')} in the last seven days.`
      : 'Here are the jobs that fit you best today.';
  return { due, sentWeek, line };
}
// The facts meter: how many of his facts he has answered (confirmed or marked not true), out of all.
export function factsMeter(counts: Record<string, number>): { done: number; total: number; text: string } {
  const done = (counts.verified ?? 0) + (counts.rejected ?? 0), total = done + (counts.check ?? 0);
  return { done, total, text: total ? (done === total ? `All ${total} facts answered.` : `${done} of ${total} facts answered.`) : 'No facts yet.' };
}

// His last seven days, oldest first: how many he sent each day, from the record's send dates. Nothing else counts.
export function weekDots(apps: AppLike[], today: string): { day: string; label: string; sent: number }[] {
  const t = Date.parse(today), names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(t - (6 - i) * 864e5), day = d.toISOString().slice(0, 10);
    return { day, label: i === 6 ? 'Today' : names[d.getUTCDay()], sent: apps.filter((a) => a.state.sentOn === day).length };
  });
}
// What Kani says, in one line, from true things only: due follow-ups first, then the best match, then the week.
export function kaniSays(p: { due: AppLike[]; sentWeek: number }, best: { title: string; firm: string; score: number } | null, hour: number, waiting = 0): string {
  if (p.due.length) return p.due.length === 1 ? `It is time to follow up with ${p.due[0].firm}.` : `${p.due.length} follow-ups are due. The oldest is ${p.due[0].firm}.`;
  if (best) return `Your best match today: ${best.title} at ${best.firm}, ${best.score} of 100.`;
  if (waiting) return `${plural(waiting, 'job is', 'jobs are')} waiting to be sorted. Build today’s list, or let me do it on my own.`;
  if (p.sentWeek) return `You sent ${plural(p.sentWeek, 'application', 'applications')} this week. Nothing new fits yet.`;
  return daypart(hour) === 'night' ? 'Nothing new tonight. Rest well.' : 'No jobs on today’s list yet. Add some, and I will sort them for you.';
}

// What Find says about its results. When nothing matches only because the list is older than the date window, it
// One line for the job index age the CLI computed. `stale` is the CLI's warning (older than its N days).
export function indexAgeNote(age: { newest?: string | null; age_days?: number | null; stale?: boolean } | null | undefined): string {
  if (!age || typeof age.age_days !== 'number' || !age.newest) return '';
  const base = `Job index newest ${age.newest}, ${age.age_days} days old.`;
  return age.stale ? `${base} It is older than the warning. More, Get fresh jobs, reads the public boards again.` : base;
}

// says how old the list is, instead of blaming his filters.
export function findSays(r: { shown: number; total: number; newest?: string | null }, maxAge: number | null, today: string): string {
  if (r.shown) return `${r.shown} of ${r.total} jobs match. Jobs you have answers for come first, then the newest.`;
  if (!r.total) return 'There are no jobs in your list yet. Add some under More, “Add jobs or facts”.';
  const age = r.newest ? Math.round((Date.parse(today) - Date.parse(r.newest)) / 864e5) : null;
  if (maxAge !== null && age !== null && age > maxAge)
    return `None of your ${r.total} jobs were posted in the last ${maxAge} days: the newest is from ${r.newest}. Choose a longer time under More filters, or add fresh jobs.`;
  return `None of your ${r.total} jobs match. Try fewer filters or other words.`;
}

// ---------- one skill, many copies ----------
// A skill found in many places (every GitHub project that uses Node.js, the CV, LinkedIn) is one thing to answer.
// Facts that name a skill (a project's language or `uses:`) are grouped by name, in list order; others stay single.
export const isSkillFact = (c: Pick<Claim, 'predicate'>) => c.predicate === 'language' || c.predicate.startsWith('uses:');
type At<T> = { at: number; item: T };
export type FactGroup<T> = { type: 'one'; at: number; item: T } | { type: 'skill' | 'role'; key: string; name: string; items: At<T>[] };
export function groupFacts<T extends { row: unknown }>(items: T[], any = false): FactGroup<T>[] {
  const out: FactGroup<T>[] = [], groups = new Map<string, Extract<FactGroup<T>, { type: 'skill' | 'role' }>>();
  items.forEach((item, at) => {
    const c = item.row as Claim;
    if (!c || typeof c.predicate !== 'string' || (!any && c.status !== 'check')) return void out.push({ type: 'one', at, item });
    // A role (its company, title and dates) is one fact; a skill named in many places is one fact.
    const role = c.id.startsWith('role:') ? c.id.slice(0, c.id.length - c.predicate.length - 1) : '';
    const type = role ? 'role' as const : isSkillFact(c) ? 'skill' as const : null;
    if (!type) return void out.push({ type: 'one', at, item });
    const key = role || c.value.trim().toLowerCase(), g = groups.get(`${type}:${key}`);
    if (g) return void g.items.push({ at, item });
    const n = { type, key, name: role ? '' : c.value.trim(), items: [{ at, item }] };
    groups.set(`${type}:${key}`, n); out.push(n);
  });
  return out.map((g) => {
    if (g.type === 'one') return g;
    if (g.items.length === 1) return { type: 'one' as const, at: g.items[0].at, item: g.items[0].item };
    return g.type === 'role' ? { ...g, name: roleName(g.items.map((x) => x.item.row as Claim)) } : g;
  });
}
// A role in one line, from its own facts: "Senior Software Engineer at Acme AB, 2023-01 to 2024-12".
export function roleName(facts: Pick<Claim, 'predicate' | 'value'>[]): string {
  const v = (p: string) => facts.find((f) => f.predicate === p)?.value ?? '';
  const when = v('start') ? `, ${v('start')} to ${v('end') || 'now'}` : '';
  return `${v('title') || 'A role'}${v('company') ? ` at ${v('company')}` : ''}${when}`;
}
const SOURCE: Record<string, [string, string]> = { github: ['GitHub project', 'GitHub projects'], cv: ['CV line', 'CV lines'], linkedin: ['LinkedIn entry', 'LinkedIn entries'] };
// Where one skill was found, in words: "26 places: 25 GitHub projects, 1 CV line".
export function foundIn(claims: Pick<Claim, 'evidence' | 'id'>[]): string {
  const n = new Map<string, number>();
  for (const c of claims) { const k = (c.evidence[0]?.source ?? c.id).split(':')[0]; n.set(k, (n.get(k) ?? 0) + 1); }
  const parts = [...n.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => { const w = SOURCE[k] ?? [k, k]; return `${v} ${v === 1 ? w[0] : w[1]}`; });
  return `Found in ${plural(claims.length, 'place', 'places')}: ${parts.join(', ')}`;
}
// What the facts badge counts: things to answer (a skill once, however many copies), not copies.
export function toAnswer(claims: Pick<Claim, 'id' | 'predicate' | 'value' | 'status'>[]): number {
  const keys = new Set<string>(), sure = confirmedSkills(claims); let one = 0;
  for (const c of claims) {
    if (c.status !== 'check') continue;
    if (c.id.startsWith('role:')) keys.add(`role:${c.id.slice(0, c.id.length - c.predicate.length - 1)}`);
    else if (!isSkillFact(c)) one++;
    else if (!sure.has(c.value.trim().toLowerCase())) keys.add(`skill:${c.value.trim().toLowerCase()}`);
  }
  return one + keys.size;
}
// Skills he has already confirmed somewhere: further copies only add evidence, they are not new questions.
export function confirmedSkills(claims: Pick<Claim, 'predicate' | 'value' | 'status'>[]): Set<string> {
  return new Set(claims.filter((c) => c.status === 'verified' && isSkillFact(c)).map((c) => c.value.trim().toLowerCase()));
}
// Scores move after a yes; the list keeps the order it was built in. True when a lower row now outscores one above.
export const outOfOrder = (scores: number[]) => scores.some((x, i) => i > 0 && x > scores[i - 1]);
// The statuses of one skill's copies, in words: "3 confirmed, 1 waiting".
export function groupStatus(claims: Pick<Claim, 'status'>[]): string {
  const n = (s: string) => claims.filter((c) => c.status === s).length;
  return [[n('verified'), 'confirmed'], [n('check'), 'waiting'], [n('rejected'), 'not true'], [n('superseded'), 'replaced']].filter(([k]) => k).map(([k, w]) => `${k} ${w}`).join(', ');
}

// ---------- what changed, in words ----------
export interface Activity {
  changes: { at: string; op: string; args?: Record<string, unknown>; state: string }[];
  statuses: { at: string; instance: string; event: string }[];
  consent: { at: string; how: string; version: string }[];
  app: { at: string; who: string; act: string }[];
}
export interface Line { at: string; who: 'You' | 'The app' | 'An agent'; text: string; state: 'done' | 'undone' | 'replaced' | ''; facts: number }
const CHANGE: Record<string, (a: Record<string, unknown>) => string> = {
  claim_verify: () => 'confirmed a fact', claim_reopen: () => 'moved a fact back to check', claim_reject: () => 'marked a fact as not true (final)',
  claim_fix: (a) => `fixed a fact’s wording to “${String(a.value ?? '')}” (final)`, skill_verify: (a) => `confirmed ${String(a.skill ?? 'a skill')}`,
  role_verify: () => 'confirmed a role', claims_verify: (a) => `confirmed ${(a.ids as unknown[] | undefined)?.length ?? 0} facts in one go`, today: () => 'rebuilt today’s list',
};
const HOW: Record<string, string> = { start: 'let the app work on its own for that session', stop: 'stopped the app working on its own', enable: 'let the app work on its own until the next version', disable: 'turned off the app working on its own' };
// One timeline, newest first. A fact's status change is folded into the change it belongs to (same second), so a
// list confirmed in one go reads as one line, with how many facts it moved.
export function activityLines(a: Activity): Line[] {
  const sec = (t: string) => t.slice(0, 19);
  // The core's log cannot say who rebuilt today's list; the app's own note can. A rebuild the app noted itself
  // (within a few seconds) is the app's, not a second line saying "you".
  const appBuilt = a.app.filter((x) => x.who === 'app' && x.act.includes('today’s list')).map((x) => Date.parse(x.at));
  const byApp = (c: { at: string; op: string }) => c.op === 'today' && appBuilt.some((t) => Math.abs(Date.parse(c.at) - t) < 5000);
  const lines: Line[] = [
    ...a.changes.filter((c) => !byApp(c)).map((c) => ({ at: c.at, who: 'You' as const, text: (CHANGE[c.op] ?? (() => `did ${c.op}`))(c.args ?? {}), state: (c.state as Line['state']) || 'done',
      facts: c.op === 'claims_verify' ? 0 : a.statuses.filter((x) => sec(x.at) === sec(c.at)).length })),
    ...a.consent.map((c) => ({ at: c.at, who: 'You' as const, text: HOW[c.how] ?? c.how, state: '' as const, facts: 0 })),
    ...a.app.filter((x) => !(x.who === 'you' && /^(let the app|stopped the app|turned off the app)/.test(x.act))).map((x) => ({ at: x.at, who: (x.who === 'app' ? 'The app' : x.who === 'agent' ? 'An agent' : 'You') as Line['who'], text: x.act, state: '' as const, facts: 0 })),
  ];
  return lines.sort((x, y) => y.at.localeCompare(x.at));
}
