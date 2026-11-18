// Live lab bridge (KSP-55 live). Local only: binds 127.0.0.1. Serves the live UI, reads the packs, the job index and
// the local app DB at runtime, and drives `kanithanj serve --loop` and `serve --agui`. It never submits anything:
// `apply` returns the posting URL, and `submitted` is only sent when the person taps "I submitted it".
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { join, resolve, extname, sep } from 'node:path';
import { parsePack, pickPackFile, dedupePacks, canonUrl, type Pack } from '../src/live/packs';
import type { Posting } from '../src/live/search';

interface Check { url: string; status: string; posted_date: string | null; checked?: string }
interface PastRow { url: string | null; firm: string; title: string; kind: 'applied' | 'rejected' }
// Search filters as the core reads them (crates/app/src/search.rs Filters).
interface Filters { q: string; region?: string[]; workplace?: string[]; role?: string[]; seniority?: string[]; maxAge: number | null; keepUndated: boolean; minFit: number | null; showPast: boolean }
import { parseClaims, cvChoices, draftPack, draftDir } from '../src/live/draft';
import { corePosting, postingIdOf, runIdOf, loopCmds, applyUrl, PROFILE, hash } from '../src/live/run';
import { runState, latestRun, applicationsOf, startedJobs } from '../src/live/applications';
import { pullToJobs } from '../src/live/pull';
import { toAnswer, confirmedSkills } from '../src/app/words';
import { allowed, jobLines } from '../src/live/guard';

const env = (k: string, d = '') => process.env[k] ?? d;
const C = {
  port: Number(env('PORT', '4180')), aguiPort: Number(env('AGUI_PORT', '4181')),
  bin: env('KANITHANJ_BIN'), home: env('KANITHANJ_HOME'), ui: env('KANITHANJ_UI'),
  packs: env('KANITHANJ_PACKS_DIR'), only: env('KANITHANJ_ONLY').split(',').filter(Boolean),
  claims: env('KANITHANJ_CLAIMS'), cvDir: env('KANITHANJ_CV_DIR'), jobs: env('KANITHANJ_JOBS'),
  pull: env('KANITHANJ_PULL'), pullScript: env('KANITHANJ_PULL_SCRIPT'), selConfig: env('KANITHANJ_SELECT_CONFIG'),
  priv: env('KANITHANJ_PRIVATE'), sourceRank: env('KANITHANJ_SOURCE_RANK'), check: env('KANITHANJ_POSTING_CHECK'),
  appdb: env('KANITHANJ_APPDB'), appdbPy: env('KANITHANJ_APPDB_PY'),
  stateBin: env('KANITHANJ_STATE_BIN'), stateDb: env('KANITHANJ_STATE_DB'),
  demo: env('KANITHANJ_DEMO') === '1', open: env('KANITHANJ_OPEN') === '1',
};
for (const k of ['bin', 'home', 'ui'] as const) if (!C[k]) { console.error(`missing ${k} (see scripts/lab-live.sh)`); process.exit(2); }
mkdirSync(C.home, { recursive: true });
// With no folders given, applications and added jobs live in the app's own home, so a first run needs no setup.
C.packs ||= join(C.home, 'applications'); mkdirSync(C.packs, { recursive: true });
// A pull fetched from inside the app (More, "Get fresh jobs") is newer than the one it was started with: use it.
{ const mine = join(C.home, 'pull', 'live_roles_desc.json');
  if (existsSync(mine) && (!C.pull || !existsSync(C.pull) || statSync(mine).mtimeMs > statSync(C.pull).mtimeMs)) C.pull = mine; }
const ownJobs = join(C.home, 'jobs.jsonl');
C.jobs ||= ownJobs;
const today = () => new Date().toISOString().slice(0, 10);
// A new id each time the app starts: a page that outlived a start (perhaps on another data store) reads everything again.
const BOOT = randomUUID();
const log = (...a: unknown[]) => console.error('[lab-live]', ...a);

// ---------- core: serve --loop (one JSON line in, one out) and serve --agui ----------
const kj = (args: string[]) => [...(['--home', C.home]), ...args];
const loop: ChildProcess = spawn(C.bin, kj(['serve', '--loop']), { stdio: ['pipe', 'pipe', 'inherit'] });
const waiting: ((v: any) => void)[] = [];
createInterface({ input: loop.stdout! }).on('line', (l) => { const w = waiting.shift(); try { w?.(JSON.parse(l)); } catch { w?.({ error: l }); } });
const send = (line: string) => new Promise<any>((r) => { waiting.push(r); loop.stdin!.write(`${line}\n`); });
// One conversation with the core at a time: a sequence (today, approve, prepare) is never interleaved with another
// request's lines, and a core that stops answering fails the request instead of hanging every later one.
let coreTurn: Promise<unknown> = Promise.resolve();
const sendAll = (lines: string[]) => {
  const turn = coreTurn.then(async () => {
    const out: any[] = [];
    for (const l of lines) {
      let timer: NodeJS.Timeout | undefined;
      const r = await Promise.race([send(l), new Promise((ok) => { timer = setTimeout(() => ok({ error: 'the core did not answer in time' }), 30_000); })]);
      clearTimeout(timer); out.push(r);
      if ((r as any)?.error) break;
    }
    return out;
  });
  coreTurn = turn.catch(() => undefined);
  return turn;
};
// The core's refusal in a run, if any: every run endpoint fails out loud on it (never a 200 with the error inside).
const refused = (outs: any[]) => outs.find((o) => o?.error)?.error as string | undefined;
const agui: ChildProcess = spawn(C.bin, kj(['serve', '--agui', `127.0.0.1:${C.aguiPort}`]), { stdio: ['ignore', 'inherit', 'inherit'] });
for (const p of [loop, agui]) p.on('exit', (c) => { log('core exited', c); process.exit(1); });

// ---------- data ----------
// Packs drafted in this run: always shown, whatever KANITHANJ_ONLY says.
const drafted: string[] = [];
function loadPacks(): Pack[] {
  const all = readdirSync(C.packs, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== 'superseded').flatMap((d) => {
    const files = readdirSync(join(C.packs, d.name)); const f = pickPackFile(files);
    return f ? [parsePack(d.name, f, readFileSync(join(C.packs, d.name, f), 'utf8'), files)] : [];
  });
  return dedupePacks(all, C.only, drafted);
}
function loadPast(): { past: PastRow[]; seen: number; companies: number } {
  if (!C.appdb || !existsSync(C.appdb)) return { past: [], seen: 0, companies: 0 };
  return JSON.parse(execFileSync('python3', [C.appdbPy, 'export', '--db', C.appdb], { encoding: 'utf8' }));
}
// One search run per pull file: a new pull (even the same day) gets its own run, keyed by the file's time.
const SEARCH_RUN = () => {
  const t = C.pull && existsSync(C.pull) ? Math.floor(statSync(C.pull).mtimeMs / 1000).toString(36) : 'none';
  return `run-search-${today()}-${t}`;
};
function runPipeline(): string {
  if (!C.pull || !existsSync(C.pull)) return 'no pull file';
  const run = SEARCH_RUN();
  if (existsSync(join(C.home, 'store', run, 'traces.json'))) return `${run} (already built)`;
  execFileSync(C.bin, kj(['ingest', '--run', run, '--pull', C.pull, ...(C.sourceRank ? ['--source-rank', C.sourceRank] : [])]), { stdio: 'ignore' });
  if (C.selConfig && C.priv) execFileSync(C.bin, kj(['select', '--run', run, '--config', C.selConfig, '--private', C.priv, '--top', '8']), { stdio: 'ignore' });
  return run;
}
const checksFile = () => join(C.home, 'checks.json');
let checks: Check[] = existsSync(checksFile()) ? JSON.parse(readFileSync(checksFile(), 'utf8')) : [];
// A job's open/closed answer is trusted for three days, then asked again (jobs close; old checks without a date count
// as stale). The newest answer per link wins.
const FRESH_DAYS = 3;
const fresh = (c: Check) => !!c.checked && (Date.parse(today()) - Date.parse(c.checked)) / 864e5 < FRESH_DAYS;
function runChecks(urls: string[]): Check[] {
  const known = new Set(checks.filter(fresh).map((c) => canonUrl(c.url)));
  const todo = urls.filter((u) => !known.has(canonUrl(u)) && /ashbyhq|greenhouse|lever|teamtailor|platsbanken|myworkdayjobs/.test(u)).slice(0, 40);
  if (C.check && todo.length) {
    try {
      const out = JSON.parse(execFileSync('python3', [C.check, ...todo], { encoding: 'utf8', timeout: 120_000 }));
      const got = out.map((o: any) => ({ url: o.url, status: o.status, posted_date: o.posted_date ?? null, checked: today() }));
      const again = new Set(got.map((c: Check) => canonUrl(c.url)));
      checks = [...checks.filter((c) => !again.has(canonUrl(c.url))), ...got];
      writeFileSync(checksFile(), JSON.stringify(checks));
    } catch (e) { log('posting_check failed', String(e)); }
  }
  return checks;
}

// One call into the core's operation table (kanithanj.cli/v1 envelope).
const coreCall = (op: string, args: unknown) => {
  try { return JSON.parse(execFileSync(C.stateBin, [C.stateDb, 'call', op, JSON.stringify(args)], { encoding: 'utf8', maxBuffer: 1 << 28 })); }
  catch (e: any) { try { return JSON.parse(e.stdout); } catch { return { ok: false, error: String(e) }; } }
};
const stateCli = (args: string[]) => execFileSync(C.stateBin, [C.stateDb, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 });
// What a first run needs to know: is there anything to look at yet? Counts come from the core and the index.
function setup() {
  let facts: Record<string, number> = {};
  let listBuilt = false, answer = 0, confirmed: string[] = [];
  if (C.stateBin && C.stateDb) {
    try {
      const prof = JSON.parse(stateCli(['profile']));
      facts = prof.counts ?? {};
      // Things to answer: a skill once, however many projects and files name it.
      const claims = (prof.entities ?? []).flatMap((e: { claims?: unknown[] }) => e.claims ?? []);
      answer = toAnswer(claims); confirmed = [...confirmedSkills(claims)];
    } catch (e) { log(String(e)); }
    const t = coreCall('today_last', {}); listBuilt = !!t.ok && t.data !== null;
  }
  return { boot: BOOT, demo: C.demo, jobs: index.length, facts, answer, confirmed, applications: packs.length, listBuilt, canAdd: !!C.stateBin && !!C.stateDb, ownJobs: C.jobs === ownJobs };
}

let packs: Pack[] = loadPacks();
let pastDb = loadPast();
// The core owns the search index, filters and ranking: we only hand it the inputs (paths and lists) and read
// the kanithanj.cli/v1 envelope back. `index` is the full unfiltered list, kept for /api/state and drafting.
let index: Posting[] = [];
// The newest posting date in the index: when nothing is new enough, the page can say how old the list is.
let newest: string | null = null;
function searchInputs() {
  const d = join(C.home, 'store', SEARCH_RUN());
  return {
    pipeline_postings: join(d, 'postings.json'), pipeline_traces: join(d, 'traces.json'),
    jobs: C.jobs && existsSync(C.jobs) ? C.jobs : null,
    packs: packs.filter((p) => p.url).map((p) => ({ id: p.id, url: p.url, firm: p.firm, role: p.role })),
    checks, past: pastDb.past,
  };
}
function coreSearch(filters: Partial<Filters>, limit: number) {
  if (!C.stateBin || !C.stateDb) throw new Error('search needs the core (KANITHANJ_STATE_BIN, KANITHANJ_STATE_DB)');
  const args = JSON.stringify({ inputs: searchInputs(), filters, date: today(), limit });
  const out = JSON.parse(execFileSync(C.stateBin, [C.stateDb, 'call', 'search', args], { encoding: 'utf8', maxBuffer: 1 << 28 }));
  if (!out.ok) throw new Error(out.error);
  return out.data as { total: number; matched: number; shown: number; rows: Posting[] };
}
function rebuild() {
  packs = loadPacks();
  try { index = coreSearch({ showPast: true }, 1_000_000).rows; } catch (e) { log(String(e)); index = []; }
  newest = index.reduce<string | null>((m, r) => (r.posted && (!m || r.posted > m) ? r.posted : m), null);
  log(`index ${index.length} open rows, packs ${packs.length}, past ${pastDb.past.length}`);
}

// The pull file into the core, converted: the core reads company / location / description / posted_at, the pull file
// says co / loc / desc / age. Merges fill a missing firm or place; nothing is overwritten.
function ingestPull(file: string): { fresh: number; merged: number } {
  if (!C.stateBin || !C.stateDb || !existsSync(file)) return { fresh: 0, merged: 0 };
  const jobs = join(C.home, 'pull-jobs.jsonl');
  writeFileSync(jobs, pullToJobs(JSON.parse(readFileSync(file, 'utf8'))));
  const o = stateCli(['ingest-postings', jobs]);
  return { fresh: Number(/^(\d+) new/.exec(o)?.[1] ?? 0), merged: Number(/(\d+) merged/.exec(o)?.[1] ?? 0) };
}

// ---------- what the app may do on its own (consent lives in the core; this app's session is its start id) ----------
// Off: only what he taps. Session (start): until stop or this app's next start. Trusted (enable): until a new version.
const consentNow = () => { const r = coreCall('consent', { session: BOOT }); return r.ok ? r.data : { state: 'off', said: 'Off: the app only does what you tap.' }; };
const mayAct = () => C.stateBin && C.stateDb && consentNow().state !== 'off';
// Work the app does on its own, waiting for consent: take in the pull it was started with, build today's list.
let pending = true;
function ownWork(): string[] {
  if (!pending || !mayAct()) return [];
  pending = false; const did: string[] = [];
  try { if (C.pull && existsSync(C.pull)) { const r = ingestPull(C.pull); did.push(`took in ${r.fresh} new and ${r.merged} known jobs from the pull`); rebuild(); } } catch (e) { log('pull failed', String(e)); }
  if (index.length && coreCall('today_last', {}).data === null) { coreCall('today', {}); did.push('built today’s list'); }
  for (const d of did) note('app', d);
  return did;
}

// ---------- what this app did (its own acts; the core keeps his changes) ----------
const ACTIVITY = () => join(C.home, 'activity.jsonl');
function note(who: 'you' | 'app' | 'agent', act: string, detail: Record<string, unknown> = {}) {
  try { writeFileSync(ACTIVITY(), `${JSON.stringify({ at: new Date().toISOString(), who, act, ...detail })}\n`, { flag: 'a' }); } catch (e) { log('activity not written', String(e)); }
}
function ownActivity(n: number): unknown[] {
  if (!existsSync(ACTIVITY())) return [];
  return readFileSync(ACTIVITY(), 'utf8').trim().split('\n').filter(Boolean).slice(-n).reverse().map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}

// ---------- applications: packs plus started runs (newest run per posting) ----------
const runFiles = () => { const d = join(C.home, 'runs'); return existsSync(d) ? readdirSync(d) : []; };
const runEvents = (run: string) => { const f = join(C.home, 'runs', `${run}.jsonl`); return existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : []; };
function savedPosting(run: string): { url: string; firm: string; role: string } | null {
  const f = join(C.home, 'lab', run, 'postings.json');
  if (!existsSync(f)) return null;
  try {
    const rows = JSON.parse(readFileSync(f, 'utf8'));
    const r = Array.isArray(rows) ? rows[0] : rows;
    return r?.url ? { url: String(r.url), firm: String(r.firm ?? ''), role: String(r.title ?? r.role ?? '') } : null;
  } catch { return null; }
}
function applicationsNow() {
  const files = runFiles();
  const byHash = new Map(index.map((r) => [hash(r.key), r]));
  const runs = startedJobs(files, (run) => {
    const saved = savedPosting(run);
    if (saved) return saved;
    const row = byHash.get(run.split('-').at(-1) ?? '');
    return row ? { url: row.url, firm: row.firm, role: row.title } : null;
  }, runEvents);
  return applicationsOf(packs, runs, (u) => { const r = byUrl(u); return r ? { firm: r.firm, role: r.title } : null; });
}

// ---------- http ----------
const list = <T extends string>(v: string | null) => (v ? (v.split(',').filter(Boolean) as T[]) : undefined);
const num = (v: string | null) => (v === null || v === '' ? null : Number(v));
function filtersOf(q: URLSearchParams): Filters {
  return { q: q.get('q') ?? '', region: list(q.get('region')), workplace: list(q.get('workplace')), role: list(q.get('role')),
    seniority: list(q.get('seniority')), maxAge: num(q.get('maxAge')), keepUndated: q.get('undated') === '1', minFit: num(q.get('minFit')), showPast: q.get('past') === '1' };
}
const json = (res: ServerResponse, code: number, v: unknown) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(v)); };
const body = (req: IncomingMessage) => new Promise<any>((r) => { let s = ''; req.on('data', (c) => (s += c)); req.on('end', () => { try { r(JSON.parse(s || '{}')); } catch { r({}); } }); });
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.riv': 'application/octet-stream', '.wasm': 'application/wasm', '.pdf': 'application/pdf' };
const inside = (root: string, p: string) => { const r = resolve(root), x = resolve(p); return x.startsWith(r + sep) ? x : null; };
const byUrl = (u: string) => index.find((r) => canonUrl(r.url) === canonUrl(u));

async function api(req: IncomingMessage, res: ServerResponse, url: URL) {
  const p = url.pathname;
  if (p === '/api/state') return json(res, 200, { applications: applicationsNow(), packs: packs.map((k) => ({ ...k, cvAlt: k.cv.found || !C.cvDir || !existsSync(C.cvDir) ? [] : cvChoices(readdirSync(C.cvDir), k.firm) })), past: pastDb.past.length, seen: pastDb.seen, companies: pastDb.companies, index: index.length, today: today(), jobsFile: !!C.jobs && existsSync(C.jobs) });
  if (p === '/api/setup') return json(res, 200, setup());
  if (p === '/api/job') {
    const r = byUrl(url.searchParams.get('url') ?? '');
    if (!r) return json(res, 404, { error: 'not in index' });
    const k = packs.find((x) => x.id === r.pack) ?? null;
    return json(res, 200, { row: r, pack: k && { ...k, cvAlt: k.cv.found || !C.cvDir || !existsSync(C.cvDir) ? [] : cvChoices(readdirSync(C.cvDir), k.firm) }, today: today() });
  }
  // First run: the person picks a file in the page; it is read in the browser and handed over as text. The core
  // imports it (every fact enters as "check"). Nothing leaves this computer.
  if (p === '/api/add' && req.method === 'POST') {
    if (!C.stateBin || !C.stateDb) return json(res, 503, { error: 'This copy was started without its data store, so nothing can be added here.' });
    const { kind, text } = await body(req);
    if (typeof text !== 'string' || !text.trim()) return json(res, 400, { error: 'That file is empty.' });
    if (text.length > 8_000_000) return json(res, 400, { error: 'That file is too large (over 8 MB).' });
    const dir = mkdtempSync(join(tmpdir(), 'kanithanj-add-'));
    try {
      if (kind === 'facts') {
        const f = join(dir, 'facts.md'); writeFileSync(f, text);
        const added = Number(/^(\d+)/.exec(stateCli(['import-cv', f]))?.[1] ?? 0);
        return json(res, 200, { added, said: added ? `${added} facts added. Each one waits for your yes.` : 'No new facts were found in that file. It needs a table with a claim and its source on each row.' });
      }
      if (kind === 'jobs') {
        const n = jobLines(text);
        if (!n) return json(res, 400, { error: 'No jobs were found in that file. It needs one job per line, each with a web address.' });
        if (C.jobs !== ownJobs) return json(res, 409, { error: 'This copy was started with its own jobs file, so jobs are added there, not here.' });
        const f = join(dir, 'jobs.jsonl'); writeFileSync(f, text);
        const fresh = Number(/^(\d+) new/.exec(stateCli(['ingest-postings', f]))?.[1] ?? n);
        writeFileSync(ownJobs, (existsSync(ownJobs) ? readFileSync(ownJobs, 'utf8') : '') + text.replace(/\s*$/, '\n'));
        rebuild(); coreCall('today', {});
        return json(res, 200, { added: n, said: fresh === n ? `${n} jobs added.` : `${n} jobs read: ${fresh} new, ${n - fresh} you already had.` });
      }
      return json(res, 400, { error: 'kind must be facts or jobs' });
    } catch (e: any) { return json(res, 400, { error: String(e.stderr ?? e).trim().slice(0, 300) }); }
    finally { rmSync(dir, { recursive: true, force: true }); }
  }
  if (p === '/api/search') {
    const f = filtersOf(url.searchParams);
    try {
      const r = coreSearch(f, 120);
      return json(res, 200, { total: r.total, shown: r.matched, rows: r.rows, newest });
    } catch (e) { return json(res, 503, { error: String(e) }); }
  }
  // Asking job sites whether postings are still open contacts the outside world: on its own only with consent;
  // otherwise only when he taps for it (tap: true).
  if (p === '/api/check' && req.method === 'POST') {
    const { urls = [], tap = false } = await body(req);
    if (!tap && !mayAct()) return json(res, 409, { error: 'off', said: 'Checking job sites waits for your go-ahead.' });
    const before = checks.length; runChecks(urls); rebuild();
    if (checks.length > before) note(tap ? 'you' : 'app', `asked job sites about ${checks.length - before} postings`);
    return json(res, 200, { checked: checks.length });
  }
  if (p === '/api/consent') {
    if (req.method !== 'POST') return json(res, 200, consentNow());
    const { mode } = await body(req);
    const r = coreCall('consent_set', { mode, session: BOOT });
    if (!r.ok) return json(res, 400, { error: r.error });
    note('you', { start: 'let the app work on its own for this session', stop: 'stopped the app working on its own', enable: 'let the app work on its own until the next version', disable: 'turned off the app working on its own' }[mode as string] ?? String(mode));
    return json(res, 200, { ...r.data, did: ownWork() });
  }
  if (p === '/api/activity') {
    const n = Math.min(200, Number(url.searchParams.get('n') ?? 60) || 60);
    const core = coreCall('activity', { n });
    // Each started application, step by step (replayable from its run log).
    const runs = runFiles().filter((f) => f.startsWith('run-live-')).map((f) => f.replace(/\.jsonl$/, '')).sort().reverse().slice(0, 20).map((run) => {
      const h = run.split('-').at(-1), r = index.find((x) => hash(x.key) === h);
      return { run, firm: r?.firm ?? '', role: r?.title ?? '', events: runEvents(run).map((e: any) => ({ at: e.ts, step: e.step, status: e.status, by: e.system })) };
    });
    return json(res, 200, { ...(core.ok ? core.data : { changes: [], statuses: [], consent: [] }), app: ownActivity(n), runs });
  }
  // Fresh jobs: run his pull script (public job-board reads only) into the app's home, put the new jobs in the core
  // (where Today's list comes from), build a search run for this pull, and rebuild today's list.
  if (p === '/api/refresh' && req.method === 'POST') {
    if (!C.pullScript) return json(res, 409, { error: 'This copy was started without a pull script, so it cannot fetch jobs.' });
    const dir = join(C.home, 'pull'); mkdirSync(dir, { recursive: true });
    let boards: Record<string, boolean> = {};
    try { execFileSync('python3', [C.pullScript], { cwd: dir, timeout: 300_000, stdio: 'ignore' }); }
    catch (e) { return json(res, 502, { error: `The job boards could not be read just now (${String(e).slice(0, 120)}). Nothing was changed.` }); }
    const file = join(dir, 'live_roles_desc.json');
    try { const f = JSON.parse(readFileSync(file, 'utf8')); boards = f.boards_ok ?? {}; } catch { return json(res, 502, { error: 'The pull wrote no readable file. Nothing was changed.' }); }
    C.pull = file;
    let fresh = 0, merged = 0;
    ({ fresh, merged } = ingestPull(file));
    const run = runPipeline(); rebuild(); coreCall('today', {});
    const ok = Object.values(boards).filter(Boolean).length;
    note('you', `fetched fresh jobs: ${fresh} new from ${ok} of ${Object.keys(boards).length} job boards`);
    return json(res, 200, { run, index: index.length, fresh, merged, boards: { ok, all: Object.keys(boards).length },
      said: `${fresh} new ${fresh === 1 ? 'job' : 'jobs'} from ${ok} of ${Object.keys(boards).length} company job boards${merged ? `; ${merged} you had were updated` : ''}. Today’s list is rebuilt.` });
  }
  if (p === '/api/draft' && req.method === 'POST') {
    const { url: u } = await body(req); const r = u && byUrl(u);
    if (!r) return json(res, 404, { error: 'not in index' });
    if (r.pack) return json(res, 200, { pack: r.pack, existed: true });
    const basis = [...packs].reverse().find((x) => x.fields.length >= 6);
    const md = draftPack({ firm: r.firm, title: r.title, url: r.url, posted: r.posted, text: '', today: today(),
      claims: C.claims && existsSync(C.claims) ? parseClaims(readFileSync(C.claims, 'utf8')) : [],
      cvs: C.cvDir && existsSync(C.cvDir) ? cvChoices(readdirSync(C.cvDir), r.firm) : [],
      basis: basis?.fields ?? [], basisFrom: basis ? basis.dir : 'no basis pack' });
    const dir = draftDir(today(), r.firm, r.title, r.url);
    mkdirSync(join(C.packs, dir), { recursive: true });
    const file = join(C.packs, dir, 'PACK-v0-draft.md');
    const existed = existsSync(file);
    if (!existed) { writeFileSync(file, md); note('you', `made answers ready for ${r.firm}: ${r.title}`, { file: dir }); }
    if (!drafted.includes(dir)) drafted.push(dir);
    rebuild();
    return json(res, 200, { pack: dir, existed });
  }
  // One application per job: the newest run is reused until it is sent; a sent job is never prepared again.
  if (p === '/api/run/prepare' && req.method === 'POST') {
    const { url: u } = await body(req); const r = u && byUrl(u);
    if (!r) return json(res, 404, { error: 'not in index' });
    const last = latestRun(runFiles(), r.key), was = last ? runState(runEvents(last)) : null;
    if (last && was?.sent) return json(res, 200, { run: last, sent: true, out: [] });
    const run = last ?? runIdOf(r.key, today()), dir = join(C.home, 'lab', run);
    if (was?.started) return json(res, 200, { run, sent: false, out: [] });
    mkdirSync(dir, { recursive: true });
    const files = { profile: join(dir, 'profile.json'), postings: join(dir, 'postings.json') };
    writeFileSync(files.profile, JSON.stringify(PROFILE));
    writeFileSync(files.postings, JSON.stringify([corePosting(r, new Date().toISOString())]));
    const out = await sendAll(loopCmds.prepare(run, postingIdOf(r), files));
    const no = refused(out);
    return no ? json(res, 409, { error: no }) : json(res, 200, { run, sent: false, out });
  }
  // Where one application stands, read from its run in the core's own record. Reading never starts a run.
  if (p === '/api/run/status') {
    const r = byUrl(url.searchParams.get('url') ?? '');
    if (!r) return json(res, 404, { error: 'not in index' });
    // The newest run for this job, from any day, so a job sent yesterday still reads as sent today.
    const run = latestRun(runFiles(), r.key) ?? runIdOf(r.key, today());
    return json(res, 200, { run, ...runState(runEvents(run)) });
  }
  if (p === '/api/run/apply' && req.method === 'POST') {
    const { run } = await body(req); const out = await sendAll(loopCmds.apply(run)); const no = refused(out);
    if (!no) note('you', 'opened a job page to apply', { run });
    return no ? json(res, 409, { error: no }) : json(res, 200, { url: applyUrl(out[0]?.ok), out: out[0] });
  }
  // Only his tap, and only for a run the core has open. Already sent is not an error: it is still sent, once.
  if (p === '/api/run/submitted' && req.method === 'POST') {
    const { run, by } = await body(req);
    if (by !== 'you') return json(res, 400, { error: 'only his tap sends submitted' });
    if (typeof run !== 'string' || !runEvents(run).length) return json(res, 409, { error: 'This application was never started here, so it cannot be marked as sent. Open the job page first.' });
    if (runState(runEvents(run)).sent) return json(res, 200, { already: true, ...runState(runEvents(run)) });
    const out = await sendAll(loopCmds.submitted(run)); const no = refused(out);
    return no ? json(res, 409, { error: no }) : json(res, 200, { out: out[0], ...runState(runEvents(run)) });
  }
  if (p === '/api/file') {
    const roots = [C.packs, C.cvDir].filter(Boolean);
    const want = url.searchParams.get('path') ?? '';
    const hit = roots.map((r) => inside(r, join(r, want))).find((x) => x && existsSync(x) && extname(x) === '.pdf' && !x.includes(`${sep}superseded${sep}`));
    if (!hit) return json(res, 404, { error: 'no such pdf' });
    res.writeHead(200, { 'content-type': 'application/pdf' }); return res.end(readFileSync(hit));
  }
  // The profile, read only (counts for the navigation). Changing a fact goes through /api/keys or /api/command,
  // where the core asks before reject and fix; the old /api/claim, which did not ask, is gone.
  if (p === '/api/profile') {
    if (!C.stateBin || !C.stateDb) return json(res, 503, { error: 'profile store not configured (KANITHANJ_STATE_BIN, KANITHANJ_STATE_DB)' });
    return json(res, 200, JSON.parse(stateCli(['profile'])));
  }
  // Today, Queue, Profile (session 6): the core owns the view. The client sends key tokens or command strings and
  // draws the screen it gets back; we only forward to `kanithanj-state call` and unwrap the kanithanj.cli/v1 envelope.
  if (p === '/api/view' || p === '/api/keys' || p === '/api/command' || p === '/api/today' || p === '/api/voice_start' || p === '/api/voice') {
    if (!C.stateBin || !C.stateDb) return json(res, 503, { error: 'profile store not configured (KANITHANJ_STATE_BIN, KANITHANJ_STATE_DB)' });
    const call = coreCall;
    if (p === '/api/voice') {
      // Push-to-talk audio from this browser: written to a private temp dir, converted to 16 kHz WAV and
      // transcribed on this machine by the core (whisper.cpp). Never forwarded anywhere; deleted at once.
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const dir = mkdtempSync(join(tmpdir(), 'kanithanj-voice-'));
      try {
        writeFileSync(join(dir, 'in.webm'), Buffer.concat(chunks));
        execFileSync('ffmpeg', ['-loglevel', 'error', '-i', join(dir, 'in.webm'), '-ar', '16000', '-ac', '1', join(dir, 'in.wav')]);
        const out = call('voice_audio', { path: join(dir, 'in.wav'), focused: url.searchParams.get('focused') === '1' });
        return out.ok ? json(res, 200, out.data) : json(res, 400, { error: out.error });
      } finally { rmSync(dir, { recursive: true, force: true }); }
    }
    const b = req.method === 'POST' ? await body(req) : {};
    const out = p === '/api/view' ? call('view', {})
      : p === '/api/voice_start' ? call('voice_start', {})
      : p === '/api/keys' ? call('keys', { keys: String(b.keys ?? '') })
      : p === '/api/command' ? call('command', { text: String(b.text ?? '') })
      : req.method === 'POST' ? call('today', {}) : call('today_last', {});
    return out.ok ? json(res, 200, out.data) : json(res, 400, { error: out.error });
  }
  return json(res, 404, { error: 'unknown' });
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  try {
    if (!allowed(req.headers.host, req.headers.origin as string | undefined, C.port)) return json(res, 403, { error: 'this address only answers its own pages' });
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (url.pathname.startsWith('/runs/')) {
      const r = await fetch(`http://127.0.0.1:${C.aguiPort}${url.pathname}`);
      res.writeHead(r.status, { 'content-type': r.headers.get('content-type') ?? 'text/plain' }); return res.end(await r.text());
    }
    // The old three pages are one app now; their addresses still work.
    const moved: Record<string, string> = { '/today.html': '/#/today', '/confirm.html': '/#/facts' };
    if (moved[url.pathname]) { res.writeHead(302, { location: moved[url.pathname] }); return res.end(); }
    const f = inside(C.ui, join(C.ui, url.pathname === '/' ? 'index.html' : url.pathname)) ?? '';
    if (!f || !existsSync(f) || !statSync(f).isFile()) { res.writeHead(404); return res.end('not found'); }
    // The page may only talk to this bridge: no outside scripts, styles, images, fonts or requests.
    const csp = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";
    res.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream', 'cache-control': 'no-store', ...(extname(f) === '.html' ? { 'content-security-policy': csp, 'referrer-policy': 'no-referrer' } : {}) }); res.end(readFileSync(f));
  } catch (e) { log(e); json(res, 500, { error: String(e) }); }
}).listen(C.port, '127.0.0.1', () => {
  try { if (C.pull) log('pipeline', runPipeline()); } catch (e) { log('pipeline failed', String(e)); }
  rebuild();
  // Taking in the pull and building today's list are the app's own work: done now only with his consent.
  const did = ownWork(); log(did.length ? `on its own: ${did.join('; ')}` : `waiting for consent before working on its own (${consentNow().state})`);
  const at = `http://127.0.0.1:${C.port}/`;
  log(`live lab on ${at}  (Ctrl-C stops it and the core)`);
  if (C.open) { try { spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [at], { stdio: 'ignore', detached: true }).on('error', () => {}).unref(); } catch { /* open it by hand */ } }
});
process.on('SIGINT', () => { loop.kill(); agui.kill(); process.exit(0); });
process.on('SIGTERM', () => { loop.kill(); agui.kill(); process.exit(0); });
