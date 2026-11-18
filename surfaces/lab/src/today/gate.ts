// Confirm gate for Today readbacks (reject, fix). The core asks "Reject X? y or Enter: yes" and takes the next y or
// <Enter> as the answer. A key he pressed before the question was on screen (typing a word, a search that missed its
// `/`, "lisbon" then Enter) must not answer it. Pure: the page passes key times and when the question appeared.

export const SETTLE_MS = 600;
const CONFIRMS = new Set(['y', '<Enter>']);

// True when this key must be dropped: a question is showing, the key would answer yes, and it was pressed before the
// question had been on screen for SETTLE_MS.
export function hold(token: string, pressedAt: number, shownAt: number | null, settle = SETTLE_MS): boolean {
  return shownAt !== null && CONFIRMS.has(token) && pressedAt < shownAt + settle;
}

export const HELD = 'Held: that key was pressed before the question showed. Read it, then press y or Enter again.';
