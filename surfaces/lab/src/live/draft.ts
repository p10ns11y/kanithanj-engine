// Draft pack (KSP-55 live). Pure: posting + CLAIMS.md + a basis pack's fields -> PACK-v0-draft.md text.
// Only claims from the CLAIMS.md table that carry a public link or a measured number are used, verbatim. Nothing is invented:
// the note is left for him to write, and every field he owns stays marked.
import type { PackField } from './packs';
import { hash } from './run';

export interface Claim { n: string; claim: string; evidence: string }

// Rows of the first claims table only (the "Not in the CV" table and later ones are skipped).
export function parseClaims(md: string): Claim[] {
  const out: Claim[] = [];
  let table = 0, inTable = false;
  for (const line of md.split(/\r?\n/)) {
    const row = line.trim().startsWith('|');
    if (row && !inTable) { inTable = true; table++; }
    if (!row) { inTable = false; continue; }
    if (table !== 1) continue;
    const c = line.split('|').slice(1, -1).map((x) => x.trim());
    if (c.length < 4 || c[0] === '#' || /^-+$/.test(c[0])) continue;
    out.push({ n: c[0], claim: c[1], evidence: c[3] });
  }
  return out.filter((c) => /https?:\/\/|\b\d/.test(c.evidence));
}

const words = (s: string) => new Set(s.toLowerCase().match(/[a-z][a-z0-9+#.-]{3,}/g) ?? []);
// Claims ranked by words shared with the posting (title + text), then table order. Deterministic.
export function pickClaims(claims: Claim[], posting: string, max = 6): Claim[] {
  const w = words(posting);
  const score = (c: Claim) => [...words(c.claim)].filter((x) => w.has(x)).length;
  return claims.map((c, i) => ({ c, i, s: score(c) })).sort((a, b) => b.s - a.s || a.i - b.i).slice(0, max)
    .sort((a, b) => a.i - b.i).map((x) => x.c);
}

// Non-superseded CVs: never anything under superseded/ or named old; firm-named files first.
export function cvChoices(files: string[], firm: string): string[] {
  const f = firm.toLowerCase();
  return files.filter((x) => x.endsWith('.pdf') && !x.includes('/') && !/old|superseded/i.test(x))
    .sort((a, b) => Number(b.toLowerCase().includes(f)) - Number(a.toLowerCase().includes(f)) || a.localeCompare(b));
}

export interface DraftIn { firm: string; title: string; url: string; posted: string | null; text: string; today: string;
  claims: Claim[]; cvs: string[]; basis: PackField[]; basisFrom: string }

export function draftPack(d: DraftIn): string {
  const picked = pickClaims(d.claims, `${d.title} ${d.text}`);
  return [
    `# ${d.firm}: ${d.title}: DRAFT v0`, '',
    `**Status:** Draft only, made in the lab on ${d.today}. Not submitted. Not reviewed.`,
    `**Link:** ${d.url}${d.posted ? ` (posted ${d.posted})` : ''}`,
    `**CV:** ${d.cvs.length ? d.cvs.map((c) => `\`${c}\``).join(' or ') : '[NO CV FOUND]'} (SI or AI wording: your call)`, '',
    '## Note to hiring team (paste-ready)', '[HE WRITES IT] from the claims below; nothing is drafted for you.', '',
    '## Claims to use (verbatim from CLAIMS.md, each with its evidence)',
    ...(picked.length ? picked.map((c) => `- #${c.n} ${c.claim} (evidence: ${c.evidence})`) : ['- none matched']), '',
    `## Form fields (* = required; copied from ${d.basisFrom})`,
    ...d.basis.map((f) => `- ${f.label}${f.required ? '*' : ''}: ${f.his ? '**[HE FILLS IN]**' : f.value}`), '',
  ].join('\n');
}

// Folder name for a new draft: date, firm and a short role slug. With the job's link, a short mark of it is added, so
// two jobs whose names cut to the same slug never share a folder (and one never shows the other's answers).
export const draftDir = (today: string, firm: string, title: string, url?: string) =>
  `${today}-${`${firm}-${title}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48).replace(/-$/, '')}${url ? `-${hash(url)}` : ''}`;
