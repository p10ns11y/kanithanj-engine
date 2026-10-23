// Live lab bridge (KSP-55 live). Local only: binds 127.0.0.1. Serves the live UI, reads the packs, the job index and
// the local app DB at runtime, and drives `kanithanj serve --loop` and `serve --agui`. It never submits anything:
// `apply` returns the posting URL, and `submitted` is only sent when the person taps "I submitted it".
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, extname, sep } from 'node:path';
import { parsePack, pickPackFile, dedupePacks, canonUrl, type Pack } from '../src/live/packs';
import type { Posting } from '../src/live/search';

interface Check { url: string; status: string; posted_date: string | null }
interface PastRow { url: string | null; firm: string; title: string; kind: 'applied' | 'rejected' }
// Search filters as the core reads them (crates/app/src/search.rs Filters).
interface Filters { q: string; region?: string[]; workplace?: string[]; role?: string[]; seniority?: string[]; maxAge: number | null; keepUndated: boolean; minFit: number | null; showPast: boolean }
import { parseClaims, cvChoices, draftPack, draftDir } from '../src/live/draft';
import { corePosting, postingIdOf, runIdOf, loopCmds, applyUrl, PROFILE } from '../src/live/run';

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
};
for (const k of ['bin', 'home', 'ui', 'packs'] as const) if (!C[k]) { console.error(`missing ${k} (see scripts/lab-live.sh)`); process.exit(2); }
mkdirSync(C.home, { recursive: true });
const today = () => new Date().toISOString().slice(0, 10);
const log = (...a: unknown[]) => console.error('[lab-live]', ...a);

// ---------- core: serve --loop (one JSON line in, one out) and serve --agui ----------
const kj = (args: string[]) => [...(['--home', C.home]), ...args];
const loop: ChildProcess = spawn(C.bin, kj(['serve', '--loop']), { stdio: ['pipe', 'pipe', 'inherit'] });
const waiting: ((v: any) => void)[] = [];
createInterface({ input: loop.stdout! }).on('line', (l) => { const w = waiting.shift(); try { w?.(JSON.parse(l)); } catch { w?.({ error: l }); } });
const send = (line: string) => new Promise<any>((r) => { waiting.push(r); loop.stdin!.write(`${line}\n`); });
const sendAll = async (lines: string[]) => { const out = []; for (const l of lines) out.push(await send(l)); return out; };
const agui: ChildProcess = spawn(C.bin, kj(['serve', '--agui', `127.0.0.1:${C.aguiPort}`]), { stdio: ['ignore', 'inherit', 'inherit'] });
for (const p of [loop, agui]) p.on('exit', (c) => { log('core exited', c); process.exit(1); });

// ---------- data ----------
function loadPacks(): Pack[] {
  const all = readdirSync(C.packs, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== 'superseded').flatMap((d) => {
    const files = readdirSync(join(C.packs, d.name)); const f = pickPackFile(files);
    return f ? [parsePack(d.name, f, readFileSync(join(C.packs, d.name, f), 'utf8'), files)] : [];
  });
  return dedupePacks(all, C.only);
}
function loadPast(): { past: PastRow[]; seen: number; companies: number } {
  if (!C.appdb || !existsSync(C.appdb)) return { past: [], seen: 0, companies: 0 };
  return JSON.parse(execFileSync('python3', [C.appdbPy, 'export', '--db', C.appdb], { encoding: 'utf8' }));
}
const SEARCH_RUN = () => `run-search-${today()}`;
function runPipeline(): string {
  if (!C.pull || !existsSync(C.pull)) return 'no pull file';
  const run = SEARCH_RUN();
  if (existsSync(join(C.home, 'store', run, 'traces.json'))) return `${run} (already built today)`;
  execFileSync(C.bin, kj(['ingest', '--run', run, '--pull', C.pull, ...(C.sourceRank ? ['--source-rank', C.sourceRank] : [])]), { stdio: 'ignore' });
  if (C.selConfig && C.priv) execFileSync(C.bin, kj(['select', '--run', run, '--config', C.selConfig, '--private', C.priv, '--top', '8']), { stdio: 'ignore' });
  return run;
}
const checksFile = () => join(C.home, 'checks.json');
let checks: Check[] = existsSync(checksFile()) ? JSON.parse(readFileSync(checksFile(), 'utf8')) : [];
function runChecks(urls: string[]): Check[] {
  const known = new Set(checks.map((c) => canonUrl(c.url)));
  const todo = urls.filter((u) => !known.has(canonUrl(u)) && /ashbyhq|greenhouse|lever|teamtailor|platsbanken|myworkdayjobs/.test(u)).slice(0, 40);
  if (C.check && todo.length) {
    try {
      const out = JSON.parse(execFileSync('python3', [C.check, ...todo], { encoding: 'utf8', timeout: 120_000 }));
      checks = [...checks, ...out.map((o: any) => ({ url: o.url, status: o.status, posted_date: o.posted_date ?? null }))];
      writeFileSync(checksFile(), JSON.stringify(checks));
    } catch (e) { log('posting_check failed', String(e)); }
  }
  return checks;
}

let packs: Pack[] = loadPacks();
let pastDb = loadPast();
// The core owns the search index, filters and ranking: we only hand it the inputs (paths and lists) and read
// the kanithanj.cli/v1 envelope back. `index` is the full unfiltered list, kept for /api/state and drafting.
let index: Posting[] = [];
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
  log(`index ${index.length} open rows, packs ${packs.length}, past ${pastDb.past.length}`);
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
  if (p === '/api/state') return json(res, 200, { packs: packs.map((k) => ({ ...k, cvAlt: k.cv.found || !C.cvDir || !existsSync(C.cvDir) ? [] : cvChoices(readdirSync(C.cvDir), k.firm) })), past: pastDb.past.length, seen: pastDb.seen, companies: pastDb.companies, index: index.length, today: today(), jobsFile: !!C.jobs && existsSync(C.jobs) });
  if (p === '/api/search') {
    const f = filtersOf(url.searchParams);
    try {
      const r = coreSearch(f, 120);
      return json(res, 200, { total: r.total, shown: r.matched, rows: r.rows });
    } catch (e) { return json(res, 503, { error: String(e) }); }
  }
  if (p === '/api/check' && req.method === 'POST') {
    const { urls = [] } = await body(req);
    runChecks(urls); rebuild();
    return json(res, 200, { checked: checks.length });
  }
  if (p === '/api/refresh' && req.method === 'POST') {
    if (C.pullScript) { const dir = join(C.home, 'pull'); mkdirSync(dir, { recursive: true }); execFileSync('python3', [C.pullScript], { cwd: dir, timeout: 300_000, stdio: 'ignore' }); C.pull = join(dir, 'live_roles_desc.json'); }
    const run = runPipeline(); rebuild();
    return json(res, 200, { run, index: index.length });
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
    const dir = draftDir(today(), r.firm, r.title);
    mkdirSync(join(C.packs, dir), { recursive: true });
    const file = join(C.packs, dir, 'PACK-v0-draft.md');
    if (!existsSync(file)) writeFileSync(file, md);
    C.only.push(r.firm.toLowerCase()); rebuild();
    return json(res, 200, { pack: dir, existed: false });
  }
  if (p === '/api/run/prepare' && req.method === 'POST') {
    const { url: u } = await body(req); const r = u && byUrl(u);
    if (!r) return json(res, 404, { error: 'not in index' });
    const run = runIdOf(r.key, today()), dir = join(C.home, 'lab', run);
    mkdirSync(dir, { recursive: true });
    const files = { profile: join(dir, 'profile.json'), postings: join(dir, 'postings.json') };
    writeFileSync(files.profile, JSON.stringify(PROFILE));
    writeFileSync(files.postings, JSON.stringify([corePosting(r, new Date().toISOString())]));
    const out = existsSync(join(C.home, 'runs', `${run}.jsonl`)) ? [] : await sendAll(loopCmds.prepare(run, postingIdOf(r), files));
    return json(res, 200, { run, out });
  }
  if (p === '/api/run/apply' && req.method === 'POST') {
    const { run } = await body(req); const [o] = await sendAll(loopCmds.apply(run));
    return json(res, 200, { url: applyUrl(o.ok), out: o });
  }
  if (p === '/api/run/submitted' && req.method === 'POST') {
    const { run, by } = await body(req);
    if (by !== 'you') return json(res, 400, { error: 'only his tap sends submitted' });
    const [o] = await sendAll(loopCmds.submitted(run)); const [f] = await sendAll(loopCmds.followups());
    return json(res, 200, { out: o, followups: f });
  }
  if (p === '/api/file') {
    const roots = [C.packs, C.cvDir].filter(Boolean);
    const want = url.searchParams.get('path') ?? '';
    const hit = roots.map((r) => inside(r, join(r, want))).find((x) => x && existsSync(x) && extname(x) === '.pdf' && !x.includes(`${sep}superseded${sep}`));
    if (!hit) return json(res, 404, { error: 'no such pdf' });
    res.writeHead(200, { 'content-type': 'application/pdf' }); return res.end(readFileSync(hit));
  }
  // Profile confirm (session 2): the core owns claim state; the UI only asks it to verify, reject, reopen or correct.
  if (p === '/api/profile' || p === '/api/claim') {
    if (!C.stateBin || !C.stateDb) return json(res, 503, { error: 'profile store not configured (KANITHANJ_STATE_BIN, KANITHANJ_STATE_DB)' });
    const st = (args: string[]) => execFileSync(C.stateBin, [C.stateDb, ...args], { encoding: 'utf8' });
    if (p === '/api/profile') return json(res, 200, JSON.parse(st(['profile'])));
    if (req.method !== 'POST') return json(res, 405, { error: 'POST only' });
    const { id, event, value } = await body(req);
    if (typeof id !== 'string') return json(res, 400, { error: 'id required' });
    try {
      if (typeof value === 'string') return json(res, 200, { id: st(['correct', id, value]).trim() });
      if (!['VERIFY', 'REJECT', 'REOPEN'].includes(event)) return json(res, 400, { error: 'event must be VERIFY, REJECT or REOPEN' });
      return json(res, 200, { status: st(['claim', id, event]).trim() });
    } catch (e: any) { return json(res, 409, { error: String(e.stderr ?? e).trim() }); }
  }
  // Today, Queue, Profile (session 6): the core owns the view. The client sends key tokens or command strings and
  // draws the screen it gets back; we only forward to `kanithanj-state call` and unwrap the kanithanj.cli/v1 envelope.
  if (p === '/api/view' || p === '/api/keys' || p === '/api/command' || p === '/api/today' || p === '/api/voice_start' || p === '/api/voice') {
    if (!C.stateBin || !C.stateDb) return json(res, 503, { error: 'profile store not configured (KANITHANJ_STATE_BIN, KANITHANJ_STATE_DB)' });
    const call = (op: string, args: unknown) => {
      try { return JSON.parse(execFileSync(C.stateBin, [C.stateDb, 'call', op, JSON.stringify(args)], { encoding: 'utf8' })); }
      catch (e: any) { try { return JSON.parse(e.stdout); } catch { return { ok: false, error: String(e) }; } }
    };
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
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (url.pathname.startsWith('/runs/')) {
      const r = await fetch(`http://127.0.0.1:${C.aguiPort}${url.pathname}`);
      res.writeHead(r.status, { 'content-type': r.headers.get('content-type') ?? 'text/plain' }); return res.end(await r.text());
    }
    const f = inside(C.ui, join(C.ui, url.pathname === '/' ? 'index.html' : url.pathname)) ?? '';
    if (!f || !existsSync(f) || !statSync(f).isFile()) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream' }); res.end(readFileSync(f));
  } catch (e) { log(e); json(res, 500, { error: String(e) }); }
}).listen(C.port, '127.0.0.1', () => {
  try { if (C.pull) log('pipeline', runPipeline()); } catch (e) { log('pipeline failed', String(e)); }
  rebuild();
  log(`live lab on http://127.0.0.1:${C.port}/  (Ctrl-C stops it and the core)`);
});
process.on('SIGINT', () => { loop.kill(); agui.kill(); process.exit(0); });
process.on('SIGTERM', () => { loop.kill(); agui.kill(); process.exit(0); });
