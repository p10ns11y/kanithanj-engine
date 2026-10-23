// Confirm screen logic (session 2). Pure: the core owns claim state; this only orders the queue, maps keys to
// requests for the core, and renders. `check` claims are shown but score 0 until you verify them.
export type Evidence = { source: string; locator: string; quote: string };
export type Claim = { id: string; predicate: string; value: string; status: string; tier: string | null; evidence: Evidence[] };
export type Entity = { subject: string; kind: string; claims: Claim[] };
export type Profile = { entities: Entity[]; counts: Record<string, number> };
export type Ui = { cursor: number; mode: 'normal' | 'insert'; draft: string; pending: string; showAll: boolean };
export type Request = { id: string; event: string } | { id: string; value: string };
export type Step = { ui: Ui; request?: Request };

export const startUi = (): Ui => ({ cursor: 0, mode: 'normal', draft: '', pending: '', showAll: false });

const OPEN = new Set(['check', 'missing']);
const KIND_ORDER = ['role', 'skill', 'project'];

// Entities with open claims first (roles, skills, projects), then done ones; within an entity, open claims first.
export function queue(p: Profile, showAll: boolean): { entity: Entity; claim: Claim }[] {
  const open = (e: Entity) => e.claims.some((c) => OPEN.has(c.status));
  const ents = p.entities
    .filter((e) => showAll || open(e))
    .map((e, i) => ({ e, i }))
    .sort((a, b) => Number(open(b.e)) - Number(open(a.e)) || KIND_ORDER.indexOf(a.e.kind) - KIND_ORDER.indexOf(b.e.kind) || a.i - b.i)
    .map(({ e }) => e);
  return ents.flatMap((entity) =>
    entity.claims
      .filter((c) => showAll || OPEN.has(c.status))
      .map((claim) => ({ entity, claim })));
}

const val = (e: Entity, p: string) => e.claims.find((c) => c.predicate === p && c.status !== 'superseded' && c.status !== 'rejected')?.value ?? '';
const when = (m: string) => m || 'present';

export function label(e: Entity): string {
  if (e.kind === 'role') return `${val(e, 'title')} at ${val(e, 'company')} (${when(val(e, 'start'))} to ${when(val(e, 'end'))})`;
  if (e.kind === 'project') return e.subject.replace(/^project:/, '');
  return e.claims[0]?.value ?? e.subject;
}

// One key in, the next UI state out, plus at most one request for the core. Verbs need a focused claim.
export function key(ui: Ui, k: string, size: number, focused?: Claim): Step {
  if (ui.mode === 'insert') {
    if (k === 'Escape') return { ui: { ...ui, mode: 'normal', draft: '' } };
    if (k === 'Enter') {
      const v = ui.draft.trim();
      const next = { ...ui, mode: 'normal' as const, draft: '' };
      return focused && v && v !== focused.value ? { ui: next, request: { id: focused.id, value: v } } : { ui: next };
    }
    if (k === 'Backspace') return { ui: { ...ui, draft: ui.draft.slice(0, -1) } };
    return k.length === 1 ? { ui: { ...ui, draft: ui.draft + k } } : { ui };
  }
  const last = Math.max(0, size - 1);
  const at = (c: number) => ({ ...ui, cursor: Math.min(last, Math.max(0, c)), pending: '' });
  if (ui.pending === 'g') return { ui: k === 'g' ? at(0) : { ...ui, pending: '' } };
  switch (k) {
    case 'j': case 'ArrowDown': return { ui: at(ui.cursor + 1) };
    case 'k': case 'ArrowUp': return { ui: at(ui.cursor - 1) };
    case 'G': return { ui: at(last) };
    case 'g': return { ui: { ...ui, pending: 'g' } };
    case 'a': return { ui: { ...at(0), showAll: !ui.showAll } };
  }
  if (!focused) return { ui };
  switch (k) {
    case 'y': return { ui, request: { id: focused.id, event: 'VERIFY' } };
    case 'n': return { ui, request: { id: focused.id, event: 'REJECT' } };
    case 'o': return { ui, request: { id: focused.id, event: 'REOPEN' } };
    case 'e': case 'i': return { ui: { ...ui, mode: 'insert', draft: focused.value } };
  }
  return { ui };
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const STATUS: Record<string, string> = { check: 'check · scores 0', verified: 'verified', rejected: 'rejected', superseded: 'superseded', missing: 'missing' };

export function render(p: Profile, ui: Ui): string {
  const q = queue(p, ui.showAll);
  const c = p.counts;
  const head = `<p class="pc-counts">${['check', 'verified', 'rejected', 'superseded'].map((s) => `<span data-s="${s}">${c[s] ?? 0} ${s}</span>`).join('')}</p>`;
  const mode = `<p class="pc-mode" data-mode="${ui.mode}">${ui.mode === 'insert' ? `INSERT · ${esc(ui.draft)}▏ · Enter saves as your correction, Esc cancels` : 'NORMAL · j/k move · y verify · n not true · e fix · o reopen · a show all'}</p>`;
  if (!q.length) return `${head}${mode}<p class="pc-empty">Nothing left to confirm.</p>`;
  let prev = '';
  const rows = q.map(({ entity, claim }, i) => {
    const group = entity.subject !== prev ? `<li class="pc-entity" data-kind="${entity.kind}">${esc(label(entity))}</li>` : '';
    prev = entity.subject;
    const ev = claim.evidence[0];
    const src = ev ? `<span class="pc-ev">${esc(ev.locator)} · “${esc(ev.quote)}”</span>` : '';
    return `${group}<li class="pc-claim" data-status="${claim.status}"${i === ui.cursor ? ' aria-current="true"' : ''}><span class="pc-pred">${esc(claim.predicate)}</span><span class="pc-val">${esc(claim.value || '(open-ended)')}</span><span class="pc-status">${STATUS[claim.status] ?? esc(claim.status)}</span>${src}</li>`;
  }).join('');
  return `${head}${mode}<ol class="pc-list">${rows}</ol>`;
}
