// Redesigned app screens. Each context (desktop/phone x light/dark, plus reduced motion) uses its own sample job for
// the steps that change something, so every screenshot shows the same state.
export const base = 'http://127.0.0.1:4190';
const N = { 'desktop-light': 2, 'desktop-dark': 3, 'phone-light': 4, 'phone-dark': 5, reduced: 7 };
const ORG = { 2: 'tailspin', 3: 'cobaltharbor', 4: 'brightline', 5: 'northwind', 7: 'alderfinch' };
const job = (n, org) => `https://jobs.ashbyhq.com/${org}/aaaaaaaa-0000-4000-8000-${String(n).padStart(12, '0')}`;
const apply = (u) => `/#/apply?job=${encodeURIComponent(u)}`;
const mine = (tag) => apply(job(N[tag], ORG[N[tag]]));
const click = (sel) => async (p) => { await p.locator(sel).first().click(); await p.waitForTimeout(400); };
const esc = async (p) => { await p.keyboard.press('Escape'); await p.waitForTimeout(300); };
export const screens = [
  { name: 'start', path: '/#/start' },
  { name: 'today', path: '/#/today', steps: async (p) => { if (await p.locator('.detail .back').isVisible()) await p.locator('.detail .back').click(); } },
  { name: 'today-open', path: '/#/today', steps: async (p) => { await p.locator('.job').first().click(); await p.waitForTimeout(300); if (await p.locator('#why').count() === 0) await p.locator('[data-k=why]').click(); }, cleanup: async (p) => { await p.locator('[data-k=why]').click(); await p.keyboard.press('Escape'); } },
  { name: 'facts', path: '/#/facts' },
  { name: 'facts-ask', path: '/#/facts', steps: click('[data-k^="no-"]'), cleanup: esc },
  { name: 'facts-all', path: '/#/facts/all' },
  { name: 'find', path: '/#/find' },
  { name: 'applications', path: '/#/applications' },
  { name: 'apply', path: apply(job(1, 'marigold')) },
  { name: 'apply-opened', path: mine, steps: async (p) => { if (await p.locator('[data-act=sent]').count() === 0) { const pop = p.waitForEvent('popup').catch(() => null); await p.locator('[data-act=open]').first().click(); (await pop)?.close(); } await p.waitForTimeout(600); } },
  { name: 'apply-sent', path: mine, steps: async (p) => { await p.locator('[data-act=sent]').click(); await p.waitForTimeout(900); } },
  { name: 'more', path: '/#/today', steps: click('#more'), cleanup: esc },
];
