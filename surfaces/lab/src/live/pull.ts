// The pull file (pull_desc.py: co, loc, desc, age in days at fetch time) in the shape the core's ingest-postings
// reads (company, location, description, posted_at as a date). Pure.
export interface PullRole { co?: string; ats?: string; title?: string; loc?: string | null; remote?: boolean | null; age?: number | null; url?: string; desc?: string }
export function pullToJobs(pull: { fetched?: string; roles?: PullRole[] }): string {
  const at = Date.parse(pull.fetched ?? '');
  return (pull.roles ?? []).filter((r) => r.url).map((r) => JSON.stringify({
    url: r.url, source: `pull:${r.ats ?? 'board'}`, company: r.co ?? '', title: r.title ?? '', location: r.loc ?? '',
    description: r.desc ?? '', remote: r.remote ?? null,
    posted_at: Number.isFinite(at) && typeof r.age === 'number' && r.age >= 0 ? new Date(at - r.age * 864e5).toISOString().slice(0, 10) : '',
  })).join('\n') + '\n';
}
