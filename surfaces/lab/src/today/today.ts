// Today and the fact lists as a thin client of the core's CCM layer. The browser turns key presses and taps into CCM
// tokens and draws the screen the core returns (`keys` / `view`): no cursor, mode, search or undo logic lives here.
// The words on screen are in src/app/words.ts; the page that draws them is live/app.ts.
export type CoverState = 'confirmed' | 'unconfirmed' | 'not_found';
export type Cover = { skill: string; claim: string | null; tier: string; points: number; unverified: string | null; state?: CoverState; alternative?: boolean };
export type Item = { text: string; class: string; covers: Cover[]; years: number | null; years_ok: boolean | null; status: string; points: number };
export type Match = { items: Item[]; skill_match: number; missing: string[]; unconfirmed?: { skill: string; claim: string }[] };
export type Row = { id: number; url: string; company: string; title: string; location: string; region: string; age_days: number | null; fit_score?: number | null; freshness_days?: number | null; live?: boolean; score: number; reasons: string[]; pending: string[]; match: Match };
export type Claim = { id: string; predicate: string; value: string; status: string; tier: string | null; evidence: { source: string; locator: string; quote: string }[] };
export type Notice = { text: string; undo: boolean };
export type Readback = { prompt: string; source: string; question?: string; op?: string };
export type View = { screen: 'today' | 'queue' | 'profile'; cursor: number; mode: 'normal' | 'search' | 'cmdline'; pending: string; query: string; open: boolean; why: boolean; message: string | null; notice?: Notice | null; readback?: Readback | null };
export type Meta = { as_of: string; considered: number; passed_filters: number; shown: number; by_region: Record<string, number> };
export type ScreenItem = { kind: 'posting' | 'claim'; id: string; label: string; status: string | null; url: string | null; row: Row | Claim };
export type Screen = { view: View; meta: Meta | null; count: number; items: ScreenItem[]; detail: Row | Claim | null; voice?: { mic: 'muted' | 'ptt' | 'listening'; note: string | null } };

const NAMED: Record<string, string> = {
  Enter: '<Enter>', Escape: '<Esc>', Backspace: '<BS>', ArrowDown: '<Down>', ArrowUp: '<Up>', Tab: '<Tab>', ' ': '<Space>', '<': '<lt>',
};
// A browser key press -> one CCM token, or null for keys the core never sees (modifiers, function keys).
export function token(k: { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }): string | null {
  if (k.metaKey || k.altKey) return null;
  if (k.ctrlKey) return k.key.length === 1 ? `<C-${k.key.toLowerCase()}>` : null;
  if (NAMED[k.key]) return NAMED[k.key];
  return k.key.length === 1 ? k.key : null;
}


// Where a key press landed: in a text box, on a button or link, or on the page itself.
export type Target = 'text' | 'control' | 'page';
// The token to send to the core for a key press, or null to leave the key to the browser. Typing stays in its text
// box; Tab always moves focus; Enter and Space on a button press that button and never answer the core.
export function forward(k: { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }, target: Target): string | null {
  if (target === 'text' || k.key === 'Tab') return null;
  if (target === 'control' && (k.key === 'Enter' || k.key === ' ')) return null;
  return token(k);
}

// A tap on row i of the list: move the core's cursor there, then press the key. One request, so no key of his can
// land between the move and the press.
export const onRow = (i: number, keys: string) => `${i + 1}G${keys}`;
// A tap always means what its button says. If the core is in the middle of something typed by keyboard (a filter, a
// command, a half-typed count or g), leave that first, so the tap's keys are not read as text.
export const tap = (v: Pick<View, 'mode' | 'pending'>, keys: string) => (v.mode !== 'normal' || v.pending ? `<Esc>${keys}` : keys);
// Text as key tokens (a filter typed into the page's own box): a literal < must be named.
export const typed = (text: string) => text.replace(/[\r\n]+/g, ' ').replace(/</g, '<lt>');
// Filter the list the way `/` does: open search, type, Enter. Empty text clears the filter.
export const filterKeys = (text: string) => (text.trim() ? `/${typed(text.trim())}<Enter>` : '/<Esc>');
// The command that fixes a fact. The core asks before it saves.
export const fixCommand = (id: string, value: string) => `:fix ${id} ${value.replace(/\s+/g, ' ').trim()}`;
// The message to show: the core's plain notice when it sent one, else its message (older cores).
export const said = (v: View): Notice | null => (v.readback ? null : v.notice ?? (v.message ? { text: v.message, undo: false } : null));
// The question to ask before a final step, in the core's own plain words.
export const question = (v: View): string | null => (v.readback ? v.readback.question ?? v.readback.prompt : null);
