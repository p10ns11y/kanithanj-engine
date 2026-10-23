// Live search rows. The index, filters and ranking live in the Rust core (crates/app/src/search.rs) and reach the
// lab only through `kanithanj-state <db> call search` (via the bridge's /api/search). Types and a display helper only.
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

// Days between two YYYY-MM-DD dates, for display ("3d").
export const ageDays = (posted: string | null, today: string): number | null =>
  posted === null ? null : Math.round((Date.parse(today) - Date.parse(posted)) / 86_400_000);
