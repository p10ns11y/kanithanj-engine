// Baseline (ff5dc7d) screens. Today states come from the page's own #keys= replay (view keys only).
export const base = 'http://127.0.0.1:4190';
const keys = (k) => async (page) => { for (const x of k) { await page.keyboard.press(x); await page.waitForTimeout(250); } };
export const screens = [
  { name: 'search', path: '/' },
  { name: 'pack', path: '/', steps: async (p) => { await p.locator('button[data-draft], button[data-prep]').first().click(); await p.waitForTimeout(1500); } },
  { name: 'today', path: '/today.html#keys=gt' },
  { name: 'today-open', path: '/today.html#keys=gt<Enter>w' },
  { name: 'queue', path: '/today.html#keys=gq' },
  { name: 'queue-reject-ask', path: '/today.html#keys=gq', steps: keys(['n']) },
  { name: 'profile', path: '/today.html#keys=gp' },
  { name: 'confirm', path: '/confirm.html' },
];
