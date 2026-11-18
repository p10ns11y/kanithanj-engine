// Live packs (presentation input only). Pure: a pack folder's file names and markdown -> what the apply screen shows.
// The packs are personal data: they are read at runtime from a local folder and never committed.
export interface PackField { label: string; value: string; required: boolean; his: boolean }
export interface Pack {
  id: string; dir: string; file: string; title: string; firm: string; role: string; url: string | null;
  cv: { name: string | null; found: boolean }; note: string; fields: PackField[];
}

const ATS = /https:\/\/(?:jobs\.ashbyhq\.com|job-boards(?:\.eu)?\.greenhouse\.io|boards\.greenhouse\.io|jobs(?:\.eu)?\.lever\.co|[a-z0-9-]+\.teamtailor\.com)\/[^\s)>`*]+/;
const HIS = /\[(?:HE FILLS IN|HIS DECISION)\]|leave (?:it )?to him|fill (?:it )?himself/i;

// PACK.md counts as v1; PACK-vN-... as vN. Highest wins, then the later name. Nothing under superseded/.
export function packVersion(name: string): number | null {
  if (!/^PACK(?:-v\d+)?[^/]*\.md$/.test(name)) return null;
  const m = /^PACK-v(\d+)/.exec(name);
  return m ? Number(m[1]) : 1;
}
export function pickPackFile(files: string[]): string | null {
  const c = files.filter((f) => !f.includes('/') && packVersion(f) !== null)
    .sort((a, b) => packVersion(a)! - packVersion(b)! || (a < b ? -1 : 1));
  return c.at(-1) ?? null;
}

function sections(md: string): { head: string; body: string[] }[] {
  const out: { head: string; body: string[] }[] = [{ head: '', body: [] }];
  for (const line of md.split(/\r?\n/)) {
    if (line.startsWith('## ')) out.push({ head: line.slice(3).trim(), body: [] });
    else out.at(-1)!.body.push(line);
  }
  return out;
}

const clean = (s: string) => s.replace(/\*\*/g, '').trim();

export function parseFields(lines: string[]): PackField[] {
  const out: PackField[] = [];
  for (const l of lines) {
    const m = /^- (.+?): (.+)$/.exec(l.trim());
    if (!m) continue;
    const label = clean(m[1]);
    out.push({ label: label.replace(/\*$/, '').trim(), value: clean(m[2]), required: label.endsWith('*'), his: HIS.test(m[2]) });
  }
  return out;
}

// Firm from the title head (or the ATS org in the URL); role is the rest, without version and status tails.
export function splitTitle(title: string, url: string | null): { firm: string; role: string } {
  const org = url ? new URL(url).pathname.split('/')[1] ?? '' : '';
  const colon = title.indexOf(':');
  // The link's org slug is often only the first word of the firm ("marigold" for "Marigold Systems: …"): when a few
  // plain words follow it up to the first colon, they are part of the firm.
  const rest = org ? title.slice(org.length, colon > 0 ? colon : undefined) : '';
  const head = org && title.toLowerCase().startsWith(org.toLowerCase())
    ? (colon > 0 && /^(?:\s+[\p{L}\p{N}&.']+){1,3}$/u.test(rest) ? title.slice(0, colon) : title.slice(0, org.length))
    : colon > 0 ? title.slice(0, colon) : title.split(' ')[0];
  const firm = head.trim() || org;
  const role = title.slice(head.length).replace(/^[:\s]+/, '')
    .split(/\s+[—–-]\s+v\d|:\s*(?:v\d|pack\b|draft\b)|\s+\(draft|\s+—\s/i)[0].trim();
  return { firm, role: role || title };
}

export function parsePack(dir: string, file: string, md: string, files: string[]): Pack {
  const secs = sections(md);
  const title = clean(/^# (.+)$/m.exec(md)?.[1] ?? dir);
  const head = secs[0].body;
  const link = head.find((l) => /^(?:- )?\*{0,2}(?:Link|Posting)\b/i.test(l) && ATS.test(l));
  const url = (link ?? md).match(ATS)?.[0] ?? null;
  const cvName = md.split(/\r?\n/).filter((l) => /\bCV\b|Resume/.test(l)).map((l) => /`([^`]+\.pdf)`/.exec(l)?.[1]).find(Boolean) ?? null;
  const noteSec = secs.find((s) => /note/i.test(s.head) && !/reference/i.test(s.head));
  const fields = secs.filter((s) => /form fields|ats answers|ats fields/i.test(s.head)).flatMap((s) => parseFields(s.body));
  const { firm, role } = splitTitle(title, url);
  return {
    id: dir, dir, file, title, firm, role, url,
    cv: { name: cvName, found: cvName !== null && files.includes(cvName) },
    note: (noteSec?.body.join('\n') ?? '').trim(), fields,
  };
}

// Canonical URL for dedupe: https, lower-case host, no trailing slash, no hash, and only the query keys that name a job
// (gh_jid, ashby_jid, jid, plus jobId/job_id/jobid, SuccessFactors career_job_req_id, requisitionId, reqId); scripts/appdb.py applies the same rule.
const JOB_KEYS = ['gh_jid', 'ashby_jid', 'jid', 'jobId', 'job_id', 'jobid', 'career_job_req_id', 'requisitionId', 'reqId'];
export function canonUrl(u: string): string {
  try {
    const x = new URL(u.trim());
    const q = JOB_KEYS.filter((k) => x.searchParams.has(k)).map((k) => `${k}=${x.searchParams.get(k)}`).join('&');
    return `https://${x.host.toLowerCase()}${x.pathname.replace(/\/+$/, '')}${q ? `?${q}` : ''}`;
  } catch { return u.trim(); }
}

// One pack per posting: the newest folder (folders are date-prefixed) wins; packs without a URL are kept by id.
// `only` limits packs to these firms (empty: all); `always` names pack folders shown whatever `only` says, e.g. one
// he just drafted, whose firm may be spelled differently in the posting and in the pack.
export function dedupePacks(packs: Pack[], only: string[] = [], always: string[] = []): Pack[] {
  const want = only.map((o) => o.toLowerCase());
  const keep = new Map<string, Pack>();
  for (const p of [...packs].sort((a, b) => (a.dir < b.dir ? -1 : 1))) {
    if (want.length && !always.includes(p.dir) && !want.some((w) => p.firm.toLowerCase().includes(w))) continue;
    keep.set(p.url ? canonUrl(p.url) : p.id, p);
  }
  return [...keep.values()];
}
