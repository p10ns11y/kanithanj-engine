// Extras are optional enhancers (SI agent tools over WebMCP, richer hints from ui-sdk). Each one is off unless the
// person turned it on in More, is loaded only then, and must leave the page exactly as it was when it is off, not
// there, or fails to load. Pure: the page passes in how to load and how to apply.
export const EXTRA_KEYS = { agent: 'kanithanj.agent', hints: 'kanithanj.hints' } as const;
export type ExtraState = 'off' | 'on' | 'unavailable';

export const wants = (stored: string | null): boolean => stored === 'on';

// Off: nothing is loaded. On: load, then apply. A failed load or a failed apply is "unavailable" and never throws,
// and apply is not called unless the load worked.
export async function extra(on: boolean, load: () => Promise<unknown>, apply: () => void): Promise<ExtraState> {
  if (!on) return 'off';
  try { await load(); apply(); return 'on'; } catch { return 'unavailable'; }
}

// What More says about an extra, in plain words.
export function extraWords(name: string, s: ExtraState): string {
  if (s === 'on') return `${name}: on.`;
  if (s === 'unavailable') return `${name}: switched on, but not available in this browser, so the page is unchanged.`;
  return `${name}: off.`;
}
