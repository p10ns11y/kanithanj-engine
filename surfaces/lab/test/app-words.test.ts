// Plain words for the live app: what a first-time person reads (synthetic data only).
import { describe, it, expect } from 'vitest';
import { activityLines, roleName, confirmedSkills, outOfOrder, groupStatus, groupFacts, foundIn, toAnswer, isSkillFact, findSays, indexAgeNote, shortPlace, daypart, greeting, pulse, factsMeter, weekDots, kaniSays, ago, jobCard, reason, coverage, requirement, listHead, fact, factCount, isNew, empty, startSteps, applySteps, note, cv, shortcuts, type Setup } from '../src/app/words';
import type { Row, Claim, Item, Cover } from '../src/today/today';

const cover = (skill: string, extra: Partial<Cover> = {}): Cover => ({ skill, claim: null, tier: 'missing', points: 0, unverified: null, ...extra });
const item = (extra: Partial<Item> = {}): Item => ({ text: 'TypeScript', class: 'required', covers: [], years: null, years_ok: null, status: 'covered', points: 1, ...extra });
const row = (extra: Partial<Row> = {}): Row => ({ id: 1, url: 'https://jobs.example.test/1', company: 'Synthwave', title: 'Product Engineer', location: 'Stockholm', region: 'SE', age_days: 3, score: 79,
  reasons: [], pending: [], match: { skill_match: 0.4, missing: [], items: [item()] }, ...extra });
const claim = (extra: Partial<Claim> = {}): Claim => ({ id: 'skill:rust:declared', predicate: 'declared', value: 'Rust', status: 'check', tier: 'declared', evidence: [{ source: 'linkedin:x', locator: 'Skills.csv row 3', quote: 'Rust' }], ...extra });
const setup = (extra: Partial<Setup> = {}): Setup => ({ demo: false, jobs: 12, facts: { check: 3, verified: 2 }, applications: 1, listBuilt: true, canAdd: true, ownJobs: true, ...extra });

describe('job index age', () => {
  it('shows the age the CLI measured, and the refresh when that age is a warning', () => {
    expect(indexAgeNote({ newest: '2026-10-26', age_days: 23, stale: true })).toBe(
      'Job index newest 2026-10-26, 23 days old. It is older than the warning. More, Get fresh jobs, reads the public boards again.',
    );
    expect(indexAgeNote({ newest: '2026-11-16', age_days: 2, stale: false })).toBe('Job index newest 2026-11-16, 2 days old.');
    expect(indexAgeNote(null)).toBe('');
    expect(indexAgeNote({ newest: null, age_days: null, stale: false })).toBe('');
  });
});

describe('dates', () => {
  it('says how long ago in words', () => expect([null, -1, 0, 1, 2, 30].map(ago)).toEqual(['date not known', 'today', 'today', 'yesterday', '2 days ago', '30 days ago']));
});

describe('a job on the list', () => {
  it('shows the core’s one score and where and when', () => {
    expect(jobCard(row())).toEqual({ score: 79, title: 'Product Engineer', firm: 'Synthwave', place: 'Stockholm', posted: 'Posted 3 days ago', flags: [] });
    expect(jobCard(row({ location: '', age_days: null }))).toMatchObject({ place: 'place not given', posted: 'Posted date not known' });
  });
  it('flags what waits for a yes and what is not in the facts, with counts the core sent', () => {
    const one = row({ match: { skill_match: 0, missing: ['Go'], unconfirmed: [{ skill: 'Rust', claim: 'c1' }], items: [] } });
    expect(jobCard(one).flags).toEqual([{ text: '1 skill needs your yes', tone: 'ask' }, { text: '1 requirement not in your facts', tone: 'plain' }]);
    const two = row({ match: { skill_match: 0, missing: ['Go', 'Java'], unconfirmed: [{ skill: 'Rust', claim: 'c1' }, { skill: 'Vue', claim: 'c2' }], items: [] } });
    expect(jobCard(two).flags).toEqual([{ text: '2 skills need your yes', tone: 'ask' }, { text: '2 requirements not in your facts', tone: 'plain' }]);
    expect(jobCard(row({ match: { skill_match: 0, missing: [], unconfirmed: [], items: [] } })).flags).toEqual([]);
  });
  it('splits a reason into points and words', () => {
    expect(reason('+25 fullstack/product/frontend title')).toEqual({ points: '+25', text: 'fullstack/product/frontend title' });
    expect(reason('-40 title outside target roles')).toEqual({ points: '-40', text: 'title outside target roles' });
    expect(reason('+0 skill match 0% from verified claims')).toEqual({ points: '+0', text: 'skill match 0% from verified claims' });
    expect(reason('no points here')).toEqual({ points: '', text: 'no points here' });
    expect(reason('x +5 y')).toEqual({ points: '', text: 'x +5 y' });
    expect(reason('+5')).toEqual({ points: '', text: '+5' });
  });
});

describe('requirements', () => {
  it('never claims anything about a job post with no readable requirements', () =>
    expect(coverage({ skill_match: 1, missing: [], items: [] })).toEqual({ text: 'This job post has no list of requirements we could read, so skills are not counted in its score.', tone: 'plain' }));
  it('good news reads as good news', () => {
    expect(coverage({ skill_match: 1, missing: [], items: [item()] })).toEqual({ text: 'Your confirmed facts cover everything this job requires.', tone: 'good' });
    expect(coverage({ skill_match: 1, missing: [], unconfirmed: [], items: [item()] }).tone).toBe('good');
  });
  it('names what is not found, and what only needs a yes', () => {
    expect(coverage({ skill_match: 0, missing: ['Go', 'Kafka'], unconfirmed: [{ skill: 'Rust', claim: 'c' }], items: [item()] })).toEqual({ text: 'Not found in your facts: Go, Kafka.', tone: 'plain' });
    expect(coverage({ skill_match: 0, missing: [], unconfirmed: [{ skill: 'Rust', claim: 'c' }, { skill: 'Vue', claim: 'd' }], items: [item()] })).toEqual({ text: 'Found in your facts but not confirmed yet: Rust, Vue. They count once you say yes.', tone: 'ask' });
  });
  it('one requirement: its kind, its state in words, and a note per skill', () => {
    expect(requirement(item({ text: '5+ years TypeScript', years: 5, years_ok: true, covers: [cover('TypeScript', { claim: 'c1', tier: 'proven', points: 1 })] })))
      .toEqual({ kind: 'Required', text: '5+ years TypeScript', state: 'You have this', tone: 'good', notes: ['TypeScript: confirmed', '5+ years: met'] });
    expect(requirement(item({ class: 'nice', status: 'needs_yes', years: 3, years_ok: false, covers: [cover('Rust', { unverified: 'c2' })] })))
      .toEqual({ kind: 'Nice to have', text: 'TypeScript', state: 'Needs your yes', tone: 'ask', notes: ['Rust: found, waiting for your yes', '3+ years: not met yet'] });
    expect(requirement(item({ class: 'unclassified', status: 'missing', covers: [cover('Go'), cover('Kotlin', { alternative: true })] })))
      .toEqual({ kind: 'Mentioned', text: 'TypeScript', state: 'Not in your facts', tone: 'plain', notes: ['Go: not found', 'Kotlin: not found, but another one listed here is'] });
    expect(requirement(item({ status: 'partial' }))).toMatchObject({ state: 'Partly covered', tone: 'plain', notes: [] });
    expect(requirement(item({ status: 'unscored' }))).toMatchObject({ state: 'Not counted', tone: 'plain' });
    expect(requirement(item({ status: 'new_state', class: 'new_class' }))).toMatchObject({ state: 'new_state', tone: 'plain', kind: 'new_class' });
  });
  it('the core’s state wins over what the fields suggest', () => {
    expect(requirement(item({ covers: [cover('Vue', { claim: 'k', unverified: 'u', state: 'not_found' })] })).notes).toEqual(['Vue: not found']);
    expect(requirement(item({ covers: [cover('Vue', { state: 'unconfirmed' })] })).notes).toEqual(['Vue: found, waiting for your yes']);
    expect(requirement(item({ covers: [cover('Vue', { state: 'confirmed' })] })).notes).toEqual(['Vue: confirmed']);
    expect(requirement(item({ covers: [cover('Vue', { alternative: false })] })).notes).toEqual(['Vue: not found']);
  });
});

describe('the list head', () => {
  const meta = { as_of: '2026-10-23', considered: 8, passed_filters: 4, shown: 2, by_region: { SE: 1 } };
  it('says how many, and whether the list is from today', () => {
    expect(listHead(meta, '2026-10-23')).toEqual({ text: '2 of 4 jobs that fit, best first · built today', stale: false });
    expect(listHead(meta, '2026-10-24')).toEqual({ text: '2 of 4 jobs that fit, best first · list from 2026-10-23', stale: true });
    expect(listHead({ ...meta, passed_filters: 1, shown: 1 }, '2026-10-23').text).toBe('1 of 1 job that fit, best first · built today');
    expect(listHead(null, '2026-10-23')).toEqual({ text: 'No list has been built yet.', stale: false });
  });
});

describe('a fact', () => {
  it('shows the value, a plain kind and status, the source, and what can be done; never the id', () => {
    const f = fact(claim());
    expect(f).toEqual({ title: 'Rust', kind: 'Skill', status: 'Waiting for your answer', tone: 'ask', from: 'Skills.csv row 3', quote: 'Rust', actions: ['yes', 'fix', 'no'] });
    expect(JSON.stringify(f)).not.toContain('skill:rust');
  });
  it('each status has its words and its actions; final ones have none', () => {
    expect(fact(claim({ status: 'verified' }))).toMatchObject({ status: 'Confirmed', tone: 'good', actions: ['reopen', 'fix'] });
    expect(fact(claim({ status: 'rejected' }))).toMatchObject({ status: 'Marked not true', tone: 'done', actions: [] });
    expect(fact(claim({ status: 'superseded' }))).toMatchObject({ status: 'Replaced by your fix', tone: 'done', actions: [] });
    expect(fact(claim({ status: 'later' }))).toMatchObject({ status: 'later', tone: 'plain', actions: [] });
  });
  it('names the kind from the predicate', () => {
    const kinds = ['uses:typescript', 'statement', 'title', 'company', 'start', 'end', 'declared', 'repo', 'language', 'other'].map((predicate) => fact(claim({ predicate })).kind);
    expect(kinds).toEqual(['Skill', 'From your CV', 'Job title', 'Company', 'Start date', 'End date', 'Skill', 'Project', 'Skill', 'Fact']);
    expect(fact(claim({ predicate: 'reuses:x' })).kind).toBe('Fact');
  });
  it('an empty value and a missing source say so', () => {
    expect(fact(claim({ value: '', evidence: [] }))).toMatchObject({ title: '(no end date: still going)', from: 'No source on file', quote: '' });
  });
});

describe('first run and empty lists', () => {
  it('counts facts and knows a new person', () => {
    expect(factCount(setup())).toBe(5);
    expect(factCount(setup({ facts: {} }))).toBe(0);
    expect(isNew(setup())).toBe(false);
    expect(isNew(setup({ jobs: 0 }))).toBe(true);
    expect(isNew(setup({ facts: {} }))).toBe(true);
  });
  it('an empty Today says why and what to do', () => {
    expect(empty('today', '', setup({ jobs: 0 }))).toEqual({ title: 'No jobs here yet', text: 'Add a list of jobs and the best ones for you show up here, scored and explained.', action: { label: 'Add jobs', go: '#/start' } });
    expect(empty('today', '', setup({ listBuilt: false }))).toEqual({ title: 'Today’s list is not built yet', text: '12 jobs are waiting to be sorted.', action: { label: 'Build today’s list', keys: 'R' } });
    expect(empty('today', '', setup({ listBuilt: false, jobs: 1 })).text).toBe('1 job is waiting to be sorted.');
    expect(empty('today', '', setup())).toEqual({ title: 'No job passed today’s filters', text: 'Jobs older than 30 days or outside your regions are left out of this list. All of them are still under Find.', action: { label: 'Look through all jobs', go: '#/find' } });
  });
  it('a filter that hides everything offers to clear it, on any screen', () => {
    for (const s of ['today', 'queue', 'profile'] as const)
      expect(empty(s, 'ru<st', setup({ jobs: 0, facts: {} }))).toEqual({ title: 'Nothing matches “ru<st”', text: 'The filter hides everything on this list.', action: { label: 'Clear the filter', keys: '/<Esc>' } });
  });
  it('empty fact lists: nothing added yet, or all done', () => {
    const none = { title: 'No facts about you yet', text: 'Add your CV facts so jobs can be matched to what you have done. Nothing is used until you confirm it.', action: { label: 'Add your facts', go: '#/start' } };
    expect(empty('queue', '', setup({ facts: {} }))).toEqual(none);
    expect(empty('profile', '', setup({ facts: {} }))).toEqual(none);
    expect(empty('queue', '', setup())).toEqual({ title: 'All checked', text: 'Every fact has your answer. Nothing is waiting for you here.', action: { label: 'See today’s jobs', go: '#/today' } });
    expect(empty('profile', '', setup())).toEqual({ title: 'Nothing to show', text: 'No facts are stored.', action: null });
  });
  it('three start steps; the first one not done is next', () => {
    const fresh = startSteps(setup({ jobs: 0, facts: {} }));
    expect(fresh.map((s) => [s.id, s.done, s.next, s.said])).toEqual([['jobs', false, true, ''], ['facts', false, false, ''], ['check', false, false, '']]);
    expect(fresh.map((s) => s.title)).toEqual(['Add jobs', 'Add facts about you', 'Say which facts are true']);
    expect(fresh.map((s) => s.text)).toEqual(['A file with one job per line. Your job search tool or the person who set this up can give you one.', 'A file with your CV facts, one per row, each with where it comes from.', 'Only facts you confirm count towards a job’s score or go into an answer.']);
    const jobs = startSteps(setup({ jobs: 1, facts: {} }));
    expect(jobs.map((s) => [s.done, s.next, s.said])).toEqual([[true, false, '1 job added'], [false, true, ''], [false, false, '']]);
    const unchecked = startSteps(setup({ facts: { check: 7 } }));
    expect(unchecked.map((s) => [s.done, s.next, s.said])).toEqual([[true, false, '12 jobs added'], [true, false, '7 facts added'], [false, true, '0 of 7 answered']]);
    const one = startSteps(setup({ facts: { verified: 1 } }));
    expect(one.map((s) => [s.done, s.next, s.said])).toEqual([[true, false, '12 jobs added'], [true, false, '1 fact added'], [true, false, '1 of 1 answered']]);
    expect(startSteps(setup()).map((s) => [s.done, s.next])).toEqual([[true, false], [true, false], [true, false]]);
    expect(startSteps(setup())[2].said).toBe('2 of 5 answered');
  });
});

describe('applying', () => {
  it('two steps: one is now, the ones before are done', () => {
    const states = (a: { opened: boolean; sent: boolean }) => applySteps(a).map((s) => s.state);
    expect(applySteps({ opened: false, sent: false }).map((s) => s.title)).toEqual(['Open the job page', 'Send it yourself']);
    expect(states({ opened: false, sent: false })).toEqual(['now', 'later']);
    expect(states({ opened: true, sent: false })).toEqual(['done', 'now']);
    expect(states({ opened: true, sent: true })).toEqual(['done', 'done']);
    expect(states({ opened: false, sent: true })).toEqual(['done', 'done']);
  });
  it('a placeholder is not a note', () => {
    const none = { ready: false, text: 'No note is written for this job yet. A note is optional: write your own on the job page if you want one.' };
    expect(note('')).toEqual(none);
    expect(note('  \n ')).toEqual(none);
    expect(note('[HE WRITES IT] from the claims below')).toEqual(none);
    expect(note('Hello, [he fills in]')).toEqual(none);
    expect(note('x [HIS DECISION] y')).toEqual(none);
    expect(note('  Hello team,\nI built it.  ')).toEqual({ ready: true, text: 'Hello team,\nI built it.' });
    expect(note('HE WRITES IT, he said [once]')).toMatchObject({ ready: true });
  });
  it('the CV line says what is there and what to do', () => {
    expect(cv({ cv: { name: 'cv.pdf', found: true } })).toEqual({ ready: true, text: 'Your CV for this job: cv.pdf' });
    expect(cv({ cv: { name: 'cv.pdf', found: false } })).toEqual({ ready: false, text: 'The CV named for this job (cv.pdf) is not in its folder. Upload the CV you want on the job page.' });
    expect(cv({ cv: { name: 'cv.pdf', found: false }, cvAlt: ['a.pdf'] })).toEqual({ ready: false, text: 'The CV named for this job (cv.pdf) is not in its folder. Pick one of your CVs below.' });
    expect(cv({ cv: { name: null, found: false }, cvAlt: [] })).toEqual({ ready: false, text: 'No CV is chosen for this job yet. Upload the CV you want on the job page.' });
    expect(cv({ cv: { name: null, found: false }, cvAlt: ['a.pdf'] })).toEqual({ ready: false, text: 'No CV is chosen for this job yet. Pick one of your CVs below.' });
  });
});

describe('keyboard shortcuts', () => {
  it('lists the keys for each screen in plain words', () => {
    expect(shortcuts('today')).toEqual([
      ['↓ or j', 'Next item'], ['↑ or k', 'Previous item'], ['Enter', 'Open the item'], ['Esc', 'Close or go back'],
      ['w', 'Show or hide how the score adds up'], ['y', 'Yes to the next skill that needs it'], ['o', 'Open the job post'], ['R', 'Rebuild today’s list'],
      ['g then t', 'Go to Today'], ['g then q', 'Go to facts to check'], ['g then p', 'Go to all facts'],
      ['u', 'Undo the last change'], ['Ctrl + r', 'Do it again'], ['/', 'Filter this list'], ['?', 'Show this list of keys']]);
    expect(shortcuts('queue').slice(4, 7)).toEqual([['y', 'Yes, this is true'], ['n', 'Not true (asks first)'], ['e', 'Fix the wording (asks first)']]);
    expect(shortcuts('queue')).toHaveLength(14);
    expect(shortcuts('profile').slice(4, 8)).toEqual([['y', 'Yes, this is true'], ['n', 'Not true (asks first)'], ['e', 'Fix the wording (asks first)'], ['o', 'Move a confirmed fact back to check']]);
    expect(shortcuts('profile')).toHaveLength(15);
  });
});

describe('welcome back', () => {
  it('names the part of the day by the hour', () => {
    expect([4, 5, 11, 12, 16, 17, 21, 22, 0].map(daypart)).toEqual(['night', 'morning', 'morning', 'day', 'day', 'evening', 'evening', 'night', 'night']);
    expect([8, 13, 19, 2].map(greeting)).toEqual(['Good morning', 'Good afternoon', 'Good evening', 'Hello again']);
  });
  const a = (firm: string, sent: boolean, sentOn: string | null, due: string | null) => ({ url: `https://jobs.example.test/${firm}`, firm, role: 'Eng', state: { sent, sentOn, due } });
  it('says follow-ups first, oldest first, only for sent jobs that are due', () => {
    const p = pulse([a('b', true, '2030-01-01', '2030-01-06'), a('a', true, '2030-01-01', '2030-01-05'), a('c', true, '2030-01-02', '2030-01-09'), a('d', false, null, '2030-01-01')], '2030-01-06');
    expect(p.due.map((x) => x.firm)).toEqual(['a', 'b']);
    expect(p.line).toBe('2 follow-ups are due.');
    expect(pulse([a('a', true, '2030-01-01', '2030-01-06')], '2030-01-06').line).toBe('1 follow-up is due.');
  });
  it('then what he sent in the last seven days, counted from the record', () => {
    const p = pulse([a('a', true, '2030-01-10', '2030-01-15'), a('b', true, '2030-01-04', '2030-01-20'), a('c', true, '2030-01-03', '2030-01-20'), a('d', true, '2030-01-11', null), a('e', true, null, null)], '2030-01-10');
    expect(p.sentWeek).toBe(2);
    expect(p.line).toBe('You sent 2 applications in the last seven days.');
    expect(pulse([a('a', true, '2030-01-10', null)], '2030-01-10').line).toBe('You sent 1 application in the last seven days.');
  });
  it('and otherwise just the list', () => {
    expect(pulse([], '2030-01-10')).toEqual({ due: [], sentWeek: 0, line: 'Here are the jobs that fit you best today.' });
  });
  it('counts answered facts out of all', () => {
    expect(factsMeter({ check: 6, verified: 1 })).toEqual({ done: 1, total: 7, text: '1 of 7 facts answered.' });
    expect(factsMeter({ verified: 2, rejected: 1 })).toEqual({ done: 3, total: 3, text: 'All 3 facts answered.' });
    expect(factsMeter({})).toEqual({ done: 0, total: 0, text: 'No facts yet.' });
  });
});

describe('Kani and the week', () => {
  const a = (firm: string, sentOn: string | null, due: string | null = null) => ({ url: `https://jobs.example.test/${firm}`, firm, role: 'Eng', state: { sent: !!sentOn, sentOn, due } });
  it('seven days, oldest first, counted from send dates only', () => {
    const w = weekDots([a('x', '2030-01-10'), a('y', '2030-01-10'), a('z', '2030-01-04'), a('old', '2030-01-03'), a('none', null)], '2030-01-10');
    expect(w.map((d) => d.day)).toEqual(['2030-01-04', '2030-01-05', '2030-01-06', '2030-01-07', '2030-01-08', '2030-01-09', '2030-01-10']);
    expect(w.map((d) => d.sent)).toEqual([1, 0, 0, 0, 0, 0, 2]);
    expect(w.map((d) => d.label)).toEqual(['Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Today']);
  });
  it('says due follow-ups first, then the best match, then the week, then rest', () => {
    const best = { title: 'Platform Engineer', firm: 'Acme', score: 70 };
    expect(kaniSays({ due: [a('Acme', '2030-01-01', '2030-01-05')], sentWeek: 0 }, best, 9)).toBe('It is time to follow up with Acme.');
    expect(kaniSays({ due: [a('B', '2030-01-01', '2030-01-04'), a('C', '2030-01-01', '2030-01-05')], sentWeek: 0 }, best, 9)).toBe('2 follow-ups are due. The oldest is B.');
    expect(kaniSays({ due: [], sentWeek: 3 }, best, 9)).toBe('Your best match today: Platform Engineer at Acme, 70 of 100.');
    expect(kaniSays({ due: [], sentWeek: 1 }, null, 9)).toBe('You sent 1 application this week. Nothing new fits yet.');
    expect(kaniSays({ due: [], sentWeek: 2 }, null, 9)).toBe('You sent 2 applications this week. Nothing new fits yet.');
    expect(kaniSays({ due: [], sentWeek: 0 }, null, 23)).toBe('Nothing new tonight. Rest well.');
    expect(kaniSays({ due: [], sentWeek: 2 }, null, 10, 14)).toBe('14 jobs are waiting to be sorted. Build today’s list, or let me do it on my own.');
    expect(kaniSays({ due: [], sentWeek: 0 }, null, 10, 1)).toBe('1 job is waiting to be sorted. Build today’s list, or let me do it on my own.');
    expect(kaniSays({ due: [], sentWeek: 0 }, null, 10)).toBe('No jobs on today’s list yet. Add some, and I will sort them for you.');
  });
});

describe('places on a card', () => {
  it('names up to three, else two and how many more', () => {
    expect(shortPlace('Stockholm')).toBe('Stockholm');
    expect(shortPlace('Berlin / Paris / Rome')).toBe('Berlin / Paris / Rome');
    expect(shortPlace('A / B / C / D / E')).toBe('A / B and 3 more');
    expect(shortPlace('A; B|C/ D')).toBe('A / B and 2 more');
    expect(shortPlace('Remote, EU')).toBe('Remote, EU');
    for (const x of ['', null, undefined, ' / ']) expect(shortPlace(x)).toBe('place not given');
  });
});

describe('what Find says', () => {
  it('counts, empty list, an old list, or filters', () => {
    expect(findSays({ shown: 3, total: 10 }, 21, '2030-02-01')).toBe('3 of 10 jobs match. Jobs you have answers for come first, then the newest.');
    expect(findSays({ shown: 0, total: 0 }, 21, '2030-02-01')).toBe('There are no jobs in your list yet. Add some under More, “Add jobs or facts”.');
    expect(findSays({ shown: 0, total: 10, newest: '2030-01-01' }, 21, '2030-02-01')).toBe('None of your 10 jobs were posted in the last 21 days: the newest is from 2030-01-01. Choose a longer time under More filters, or add fresh jobs.');
    expect(findSays({ shown: 0, total: 10, newest: '2030-01-25' }, 21, '2030-02-01')).toBe('None of your 10 jobs match. Try fewer filters or other words.');
    expect(findSays({ shown: 0, total: 10, newest: '2030-01-11' }, 21, '2030-02-01')).toBe('None of your 10 jobs match. Try fewer filters or other words.');
    expect(findSays({ shown: 0, total: 10, newest: null }, 21, '2030-02-01')).toBe('None of your 10 jobs match. Try fewer filters or other words.');
    expect(findSays({ shown: 0, total: 10, newest: '2030-01-01' }, null, '2030-02-01')).toBe('None of your 10 jobs match. Try fewer filters or other words.');
  });
});

describe('one skill, many copies', () => {
  const c = (id: string, predicate: string, value: string, status = 'check', source = id) => ({ row: { id, predicate, value, status, tier: null, evidence: [{ source, locator: '', quote: '' }] } });
  const items = [c('p1', 'uses:node-js', 'Node.js', 'check', 'github:a'), c('r1', 'title', 'Engineer'), c('p2', 'uses:node-js', 'node.js ', 'check', 'github:b'),
    c('cv1', 'uses:node-js', 'Node.js', 'check', 'cv:1'), c('p3', 'language', 'Rust', 'check', 'github:c'), c('p4', 'uses:react', 'React', 'verified'), c('p5', 'uses:react', 'React', 'check')];
  it('groups waiting copies of a skill by name, in list order; others stay single', () => {
    const g = groupFacts(items);
    expect(g.map((x) => (x.type === 'one' ? `one:${x.at}` : `skill:${x.name}:${x.items.map((i) => i.at).join(',')}`))).toEqual(['skill:Node.js:0,2,3', 'one:1', 'one:4', 'one:5', 'one:6']);
    expect(groupFacts([])).toEqual([]);
    expect(groupFacts([{ row: null }])).toEqual([{ type: 'one', at: 0, item: { row: null } }]);
  });
  it('says where a skill was found', () => {
    expect(foundIn([items[0].row, items[2].row, items[3].row])).toBe('Found in 3 places: 2 GitHub projects, 1 CV line');
    expect(foundIn([items[0].row])).toBe('Found in 1 place: 1 GitHub project');
    expect(foundIn([{ id: 'linkedin:x', evidence: [] }, { id: 'li', evidence: [{ source: 'linkedin:9', locator: '', quote: '' }] }])).toBe('Found in 2 places: 2 LinkedIn entries');
    expect(foundIn([{ id: 'odd:1', evidence: [] }])).toBe('Found in 1 place: 1 odd');
  });
  it('counts things to answer, a skill once', () => {
    expect(toAnswer(items.map((x) => x.row))).toBe(3); // React is confirmed once: its other copy is evidence, not a question
    expect([...confirmedSkills(items.map((x) => x.row))]).toEqual(['react']);
    expect(toAnswer([])).toBe(0);
    expect(isSkillFact({ predicate: 'language' })).toBe(true);
    expect(isSkillFact({ predicate: 'title' })).toBe(false);
  });
});

describe('after a yes', () => {
  it('knows when the built order no longer matches the scores', () => {
    expect(outOfOrder([70, 66, 63])).toBe(false);
    expect(outOfOrder([70, 70, 63])).toBe(false);
    expect(outOfOrder([70, 64, 67])).toBe(true);
    expect(outOfOrder([])).toBe(false);
  });
  it('groups every status on the all-facts list, and says the mix', () => {
    const c = (id: string, status: string) => ({ row: { id, predicate: 'uses:rust', value: 'Rust', status, tier: null, evidence: [] } });
    const g = groupFacts([c('a', 'verified'), c('b', 'check'), c('d', 'rejected')], true);
    expect(g.length).toBe(1);
    expect(groupFacts([c('a', 'verified'), c('b', 'check')]).map((x) => x.type)).toEqual(['one', 'one']);
    expect(groupStatus([{ status: 'verified' }, { status: 'verified' }, { status: 'check' }, { status: 'rejected' }, { status: 'superseded' }])).toBe('2 confirmed, 1 waiting, 1 not true, 1 replaced');
  });
});

describe('a role is one fact', () => {
  const r = (pred: string, value: string, status = 'check') => ({ row: { id: `role:acme:eng:2023-01:${pred}`, predicate: pred, value, status, tier: null, evidence: [] } });
  it('groups a role by its subject and names it from its facts', () => {
    const g = groupFacts([r('company', 'Acme AB'), r('title', 'Engineer'), r('start', '2023-01'), r('end', '2024-12'), { row: { id: 'role:beta:x:2020-01:title', predicate: 'title', value: 'Lead', status: 'check', tier: null, evidence: [] } }]);
    expect(g.map((x) => (x.type === 'one' ? `one:${x.at}` : `${x.type}:${x.key}:${x.name}:${x.items.length}`))).toEqual(['role:role:acme:eng:2023-01:Engineer at Acme AB, 2023-01 to 2024-12:4', 'one:4']);
    expect(toAnswer([r('company', 'Acme AB').row, r('title', 'Engineer').row, r('end', '', 'verified').row])).toBe(1);
  });
  it('names what it has', () => {
    expect(roleName([{ predicate: 'title', value: 'Engineer' }, { predicate: 'start', value: '2023-01' }])).toBe('Engineer, 2023-01 to now');
    expect(roleName([{ predicate: 'company', value: 'Acme' }])).toBe('A role at Acme');
  });
});

describe('what changed', () => {
  it('one timeline, newest first, a batch as one line with its facts, app acts marked', () => {
    const l = activityLines({
      changes: [{ at: '2030-01-01T10:00:05.100Z', op: 'claims_verify', args: { ids: ['a', 'b', 'c'] }, state: 'done' }, { at: '2030-01-01T09:00:00.000Z', op: 'skill_verify', args: { skill: 'Rust' }, state: 'undone' }, { at: '2030-01-01T08:00:00.000Z', op: 'odd', state: '' }],
      statuses: [{ at: '2030-01-01T10:00:05.200Z', instance: 'claim:a', event: 'VERIFY' }, { at: '2030-01-01T10:00:05.900Z', instance: 'claim:b', event: 'VERIFY' }, { at: '2030-01-01T07:00:00.000Z', instance: 'claim:z', event: 'VERIFY' }],
      consent: [{ at: '2030-01-01T09:30:00.000Z', how: 'start', version: '1' }],
      app: [{ at: '2030-01-01T09:45:00.000Z', who: 'app', act: 'built today’s list' }, { at: '2030-01-01T09:30:00.100Z', who: 'you', act: 'let the app work on its own for this session' }, { at: '2030-01-01T09:50:00.000Z', who: 'you', act: 'fetched fresh jobs' }, { at: '2030-01-01T09:55:00.000Z', who: 'agent', act: 'read today' }],
    });
    expect(l.map((x) => `${x.who}|${x.text}|${x.state}|${x.facts}`)).toEqual([
      'You|confirmed 3 facts in one go|done|0', 'An agent|read today||0', 'You|fetched fresh jobs||0', 'The app|built today’s list||0',
      'You|let the app work on its own for that session||0', 'You|confirmed Rust|undone|0', 'You|did odd|done|0',
    ]);
  });
});

describe('who rebuilt the list', () => {
  it('a rebuild the app noted is the app’s, once; his own rebuild stays his', () => {
    const l = activityLines({ changes: [{ at: '2030-01-01T10:00:01.000Z', op: 'today', state: 'done' }, { at: '2030-01-01T11:00:00.000Z', op: 'today', state: 'done' }], statuses: [], consent: [],
      app: [{ at: '2030-01-01T10:00:00.000Z', who: 'app', act: 'built today’s list' }] });
    expect(l.map((x) => `${x.who}|${x.text}`)).toEqual(['You|rebuilt today’s list', 'The app|built today’s list']);
  });
});

describe('what changed: every kind of line', () => {
  const ch = (op: string, args: Record<string, unknown> = {}, state = 'done') => ({ at: '2030-01-01T10:00:00.000Z', op, args, state });
  it('names each change', () => {
    const text = (c: ReturnType<typeof ch>) => activityLines({ changes: [c], statuses: [], consent: [], app: [] })[0];
    expect(text(ch('claim_verify')).text).toBe('confirmed a fact');
    expect(text(ch('claim_reopen')).text).toBe('moved a fact back to check');
    expect(text(ch('claim_reject')).text).toBe('marked a fact as not true (final)');
    expect(text(ch('claim_fix', { value: 'Rust' })).text).toBe('fixed a fact’s wording to “Rust” (final)');
    expect(text(ch('claim_fix')).text).toBe('fixed a fact’s wording to “” (final)');
    expect(text(ch('skill_verify')).text).toBe('confirmed a skill');
    expect(text(ch('role_verify')).text).toBe('confirmed a role');
    expect(text(ch('claims_verify')).text).toBe('confirmed 0 facts in one go');
    expect(text(ch('today')).text).toBe('rebuilt today’s list');
    expect(text(ch('claim_verify', {}, 'replaced')).state).toBe('replaced');
    expect(text(ch('claim_verify', {}, '')).state).toBe('done');
    expect(text({ at: 'x', op: 'claim_verify', state: 'done' } as never).text).toBe('confirmed a fact');
  });
  it('names each consent change and keeps his consent notes once', () => {
    const l = activityLines({ changes: [], statuses: [], app: [
      { at: '2030-01-01T09:00:01.000Z', who: 'you', act: 'stopped the app working on its own' },
      { at: '2030-01-01T09:00:02.000Z', who: 'you', act: 'turned off the app working on its own' },
      { at: '2030-01-01T09:00:03.000Z', who: 'you', act: 'let the app work on its own until the next version' },
      { at: '2030-01-01T09:00:04.000Z', who: 'robot', act: 'odd' }],
      consent: ['stop', 'enable', 'disable', 'other'].map((how, i) => ({ at: `2030-01-01T08:00:0${i}.000Z`, how, version: '1' })) });
    expect(l.map((x) => `${x.who}|${x.text}`)).toEqual(['You|odd', 'You|other', 'You|turned off the app working on its own',
      'You|let the app work on its own until the next version', 'You|stopped the app working on its own']);
  });
  it('folds status changes of the same second only', () => {
    const l = activityLines({ changes: [ch('skill_verify', { skill: 'Go' })], consent: [], app: [],
      statuses: [{ at: '2030-01-01T10:00:00.900Z', instance: 'a', event: 'VERIFY' }, { at: '2030-01-01T10:00:01.000Z', instance: 'b', event: 'VERIFY' }] });
    expect(l[0].facts).toBe(1);
  });
  it('an app rebuild more than five seconds away is not the same rebuild', () => {
    const at = (s: number) => `2030-01-01T10:00:${String(s).padStart(2, '0')}.000Z`;
    const run = (s: number) => activityLines({ changes: [{ at: at(s), op: 'today', state: 'done' }], statuses: [], consent: [], app: [{ at: at(0), who: 'app', act: 'built today’s list' }] }).length;
    expect(run(4)).toBe(1);
    expect(run(6)).toBe(2);
    expect(activityLines({ changes: [{ at: at(1), op: 'today', state: 'done' }], statuses: [], consent: [], app: [{ at: at(0), who: 'you', act: 'built today’s list' }] }).length).toBe(2);
    expect(activityLines({ changes: [{ at: at(1), op: 'today', state: 'done' }], statuses: [], consent: [], app: [{ at: at(0), who: 'app', act: 'took in jobs' }] }).length).toBe(2);
  });
});
