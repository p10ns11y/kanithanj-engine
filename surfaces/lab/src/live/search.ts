// Live search (KSP-55 live): one index from the kanithanj pipeline (ingest + select) and the job index file, deduped by URL.
// Pure and deterministic: every filter and the ranking are rules. Fit is the pipeline's score, shown as received.
import { canonUrl } from './packs';

export type Region = 'SE' | 'EU' | 'US' | 'other';
export type Workplace = 'remote' | 'hybrid' | 'onsite';
export type RoleType = 'fde' | 'fullstack' | 'frontend' | 'backend' | 'platform' | 'applied' | 'other';
export type Seniority = 'staff' | 'lead' | 'senior' | 'mid' | 'junior';
export type Status = 'open' | 'closed' | 'unknown';
export type Past = 'applied' | 'rejected' | null;

export interface Posting {
  url: string; key: string; firm: string; title: string; location: string; region: Region | null; workplace: Workplace;
  posted: string | null; fit: number | null; fitBy: 'pipeline' | 'index' | null; gates: boolean | null; role: RoleType; seniority: Seniority;
  sources: string[]; status: Status; past: Past; pack: string | null;
}

const has = (re: RegExp, s: string) => re.test(s);
const SE = /sweden|stockholm|gothenburg|göteborg|malm[öo]|uppsala|\bSE\b/i;
const US = /united states|\bUSA?\b|new york|san francisco|seattle|boston|austin|chicago|los angeles|\bNYC?\b|\bSF\b|americas/i;
const EU = /europe|\bEU\b|emea|germany|berlin|munich|france|paris|netherlands|amsterdam|spain|madrid|barcelona|ireland|dublin|poland|warsaw|portugal|lisbon|italy|milan|denmark|copenhagen|finland|helsinki|austria|vienna|belgium|brussels|czech|prague|estonia|tallinn|norway|oslo/i;

export function regionOf(location: string, given?: string | null): Region | null {
  if (given === 'SE' || given === 'EU' || given === 'US') return given;
  if (has(SE, location)) return 'SE';
  if (has(EU, location)) return 'EU';
  if (has(US, location)) return 'US';
  return location.trim() && !/^remote$/i.test(location.trim()) ? 'other' : null;
}
export function workplaceOf(location: string, remote: unknown): Workplace {
  if (remote === 'remote' || remote === 'hybrid' || remote === 'onsite') return remote;
  if (/hybrid/i.test(location)) return 'hybrid';
  if (remote === true || /remote/i.test(location)) return 'remote';
  return 'onsite';
}
export function roleOf(title: string): RoleType {
  if (/forward.?deployed|\bFDE\b|solutions? engineer/i.test(title)) return 'fde';
  if (/full.?stack/i.test(title)) return 'fullstack';
  if (/front.?end|\bUI\b|design engineer/i.test(title)) return 'frontend';
  if (/platform|infra|\bSRE\b|devops|reliability|sdk|developer tools/i.test(title)) return 'platform';
  if (/back.?end/i.test(title)) return 'backend';
  if (/applied|agent|machine learning|\bML\b|research engineer/i.test(title)) return 'applied';
  return 'other';
}
export function seniorityOf(title: string): Seniority {
  if (/staff|principal|distinguished/i.test(title)) return 'staff';
  if (/\blead\b|head of|manager|director/i.test(title)) return 'lead';
  if (/senior|\bsr\.?\b/i.test(title)) return 'senior';
  if (/junior|\bjr\.?\b|intern|graduate|new grad/i.test(title)) return 'junior';
  return 'mid';
}
// YYYY-MM-DD of any ISO-ish date, else null.
export const dayOf = (v: unknown): string | null => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
export const ageDays = (posted: string | null, today: string): number | null =>
  posted === null ? null : Math.round((Date.parse(today) - Date.parse(posted)) / 86_400_000);

const SENIORITY: Seniority[] = ['staff', 'lead', 'senior', 'mid', 'junior'];
function make(o: { url: string; firm: string; title: string; location: string; remote: unknown; posted: unknown; fit?: unknown; fitBy?: 'pipeline' | 'index'; gates?: unknown; region?: string | null; source: string; status?: unknown; seniority?: unknown }): Posting {
  const location = o.location ?? '';
  const st = o.status === 'open' || o.status === 'closed' ? o.status : 'unknown';
  return {
    url: o.url, key: canonUrl(o.url), firm: o.firm, title: o.title, location,
    region: regionOf(location, o.region), workplace: workplaceOf(location, o.remote), posted: dayOf(o.posted),
    fit: typeof o.fit === 'number' ? o.fit : null, fitBy: typeof o.fit === 'number' ? o.fitBy ?? null : null, gates: typeof o.gates === 'boolean' ? o.gates : null,
    role: roleOf(o.title), seniority: o.seniority === 'principal' ? 'staff' : SENIORITY.includes(o.seniority as Seniority) ? (o.seniority as Seniority) : seniorityOf(o.title), sources: [o.source], status: st, past: null, pack: null,
  };
}

// kanithanj ingest postings.json + select traces.json, joined on posting_id. An ingested posting was open at pull time.
export function fromPipeline(postings: any[], traces: any[]): Posting[] {
  const t = new Map(traces.map((x) => [x.posting_id, x]));
  return postings.filter((p) => typeof p?.url === 'string').map((p) => {
    const x = t.get(p.posting_id);
    return make({ url: p.url, firm: p.firm ?? '', title: p.title ?? '', location: p.location ?? '', remote: p.remote, posted: p.published_at,
      fit: x?.score, fitBy: 'pipeline', gates: x?.gates_passed, region: x?.region ?? null, source: 'pipeline', status: p.open === false ? 'closed' : 'unknown' });
  });
}

// Job index lines (jobs.jsonl from the index worker). Field names are read tolerantly; a line with no URL is skipped.
export function fromIndex(lines: string): Posting[] {
  const out: Posting[] = [];
  for (const l of lines.split(/\r?\n/)) {
    if (!l.trim()) continue;
    let j: any;
    try { j = JSON.parse(l); } catch { continue; }
    const url = j.url ?? j.apply_url ?? j.link;
    if (typeof url !== 'string' || !/^https?:\/\//.test(url)) continue;
    const loc = j.location ?? (Array.isArray(j.locations) ? j.locations.join(', ') : '');
    out.push(make({ url, firm: j.company ?? j.firm ?? j.org ?? '', title: j.title ?? '', location: typeof loc === 'string' ? loc : '',
      remote: j.remote ?? j.is_remote ?? (j.workplace === 'remote' ? true : undefined),
      posted: j.posted_at ?? j.published_at ?? j.posted_date ?? j.date, region: typeof j.region === 'string' ? j.region : null,
      fit: typeof j.fit_score === 'number' ? (j.fit_score > 1 ? j.fit_score / 100 : j.fit_score) : null, fitBy: 'index',
      seniority: j.seniority, source: `index:${j.source ?? 'jobs'}`, status: j.status }));
    const row = out.at(-1)!;
    // also_seen_in names other sources of the same posting; prior_application is the index's own history match.
    if (Array.isArray(j.also_seen_in)) row.sources.push(...j.also_seen_in.filter((x: unknown) => typeof x === 'string').map((x: string) => `index:${x}`));
    if (typeof j.prior_application === 'string' && j.prior_application) row.past = /reject/i.test(j.prior_application) ? 'rejected' : 'applied';
  }
  return out;
}

// One row per canonical URL. A row with the pipeline's fit wins over one with the index's fit or none; sources are merged;
// closed wins over open.
export function dedupe(rows: Posting[]): Posting[] {
  const m = new Map<string, Posting>();
  for (const r of rows) {
    const a = m.get(r.key);
    if (!a) { m.set(r.key, { ...r, sources: [...r.sources] }); continue; }
    const w = (x: Posting) => (x.fitBy === 'pipeline' ? 2 : x.fitBy === 'index' ? 1 : 0);
    const base = w(r) > w(a) ? { ...r } : a;
    m.set(r.key, { ...base, posted: base.posted ?? a.posted ?? r.posted, past: a.past === 'rejected' || r.past === 'rejected' ? 'rejected' : a.past ?? r.past, sources: [...new Set([...a.sources, ...r.sources])],
      status: a.status === 'closed' || r.status === 'closed' ? 'closed' : a.status === 'open' || r.status === 'open' ? 'open' : 'unknown' });
  }
  return [...m.values()];
}

export interface Check { url: string; status: Status; posted_date: string | null }
// posting_check.py results: status replaces ours; its posted date fills a missing one.
export function applyChecks(rows: Posting[], checks: Check[]): Posting[] {
  const c = new Map(checks.map((x) => [canonUrl(x.url), x]));
  return rows.map((r) => { const x = c.get(r.key); return x ? { ...r, status: x.status, posted: r.posted ?? dayOf(x.posted_date) } : r; });
}

export interface PastRow { url: string | null; firm: string; title: string; kind: 'applied' | 'rejected' }
const ft = (f: string, t: string) => `${f.toLowerCase().replace(/[^a-z0-9]/g, '')}|${t.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
// Marks from the imported history: by URL, else by firm + title. Rejected wins over applied.
export function markPast(rows: Posting[], past: PastRow[]): Posting[] {
  const byUrl = new Map<string, Past>(), byFt = new Map<string, Past>();
  const put = (m: Map<string, Past>, k: string, v: Past) => { if (m.get(k) !== 'rejected') m.set(k, v); };
  for (const p of past) { if (p.url) put(byUrl, canonUrl(p.url), p.kind); put(byFt, ft(p.firm, p.title), p.kind); }
  return rows.map((r) => ({ ...r, past: byUrl.get(r.key) ?? byFt.get(ft(r.firm, r.title)) ?? r.past }));
}
export function markPacks(rows: Posting[], packs: { id: string; url: string | null }[]): Posting[] {
  const m = new Map(packs.filter((p) => p.url).map((p) => [canonUrl(p.url!), p.id]));
  return rows.map((r) => ({ ...r, pack: m.get(r.key) ?? null }));
}

export interface Filters {
  q?: string; region?: Region[]; workplace?: Workplace[]; role?: RoleType[]; seniority?: Seniority[];
  maxAge?: number | null; keepUndated?: boolean; minFit?: number | null; showPast?: boolean;
}
export function filter(rows: Posting[], f: Filters, today: string): Posting[] {
  const q = f.q?.trim().toLowerCase();
  return rows.filter((r) => {
    if (r.status === 'closed') return false;
    if (r.past && !f.showPast) return false;
    if (q && !`${r.firm} ${r.title} ${r.location}`.toLowerCase().includes(q)) return false;
    if (f.region?.length && !(r.region && f.region.includes(r.region))) return false;
    if (f.workplace?.length && !f.workplace.includes(r.workplace)) return false;
    if (f.role?.length && !f.role.includes(r.role)) return false;
    if (f.seniority?.length && !f.seniority.includes(r.seniority)) return false;
    if (f.maxAge != null) { const a = ageDays(r.posted, today); if (a === null ? !f.keepUndated : a > f.maxAge) return false; }
    if (f.minFit != null && !(r.fit !== null && r.fit >= f.minFit)) return false;
    return true;
  });
}
// Rule order: has a pack, fit high to low (unscored last), newer first (undated last), then firm, title, URL.
export function rank(rows: Posting[]): Posting[] {
  const n = (v: number | null, d: number) => (v === null ? d : v);
  return [...rows].sort((a, b) =>
    Number(b.pack !== null) - Number(a.pack !== null) || n(b.fit, -1) - n(a.fit, -1) ||
    (b.posted ?? '').localeCompare(a.posted ?? '') || a.firm.localeCompare(b.firm) || a.title.localeCompare(b.title) || a.key.localeCompare(b.key));
}
