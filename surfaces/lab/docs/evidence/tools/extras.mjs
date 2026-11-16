// Extras: off = the plain page (no SDK request, same top bar); on = hint present; blocked chunk = page unchanged.
import { chromium } from 'playwright-core';
const out = process.argv[2]; const b = await chromium.launch(); const r = {};
const top = (p) => p.evaluate(() => document.querySelector('.top').innerHTML.replace(/\s+/g, ' '));
async function run(name, { on, block }) {
  const ctx = await b.newContext({ viewport: { width: 375, height: 812 } }); const p = await ctx.newPage(); const asked = [];
  p.on('request', (q) => { if (/tooltip|enhance-ui/.test(q.url())) asked.push(q.url().split('/').pop().replace(/-[\w-]+\.js/, '.js')); });
  if (block) await ctx.route(/tooltip-.*\.js/, (x) => x.abort());
  await p.goto('http://127.0.0.1:4190/#/today'); await p.waitForSelector('.job');
  if (on) { await p.evaluate(() => localStorage.setItem('kanithanj.hints', 'on')); await p.reload(); await p.waitForSelector('.job'); await p.waitForTimeout(800); }
  const errors = []; p.on('pageerror', (e) => errors.push(String(e)));
  r[name] = { sdkRequests: [...new Set(asked)], hasTooltip: await p.locator('ui-tooltip').count(), lockIs: await p.evaluate(() => document.querySelector('.private').tagName), errors };
  if (on && !block) { await p.locator('button.private').focus(); await p.waitForTimeout(500); r[name].hintText = (await p.locator('ui-tooltip-content').innerText()).trim(); await p.screenshot({ path: `${out}/extras-hint-on.png` }); }
  r[name].top = await top(p); await ctx.close();
}
await run('off', { on: false }); await run('on', { on: true }); await run('onButBlocked', { on: true, block: true });
r.offEqualsBlocked = r.off.top === r.onButBlocked.top; for (const k of ['off', 'on', 'onButBlocked']) delete r[k].top;
// WebMCP half: this Chromium has no flag set, so it reports skipped rather than failing.
{ const p = await (await b.newContext()).newPage(); await p.goto('http://127.0.0.1:4190/?agent=on#/today'); await p.waitForSelector('.job'); await p.waitForTimeout(600);
  const has = await p.evaluate(() => 'modelContext' in navigator || 'modelContext' in document);
  r.webmcp = has ? { badge: await p.locator('.agent-badge').count() } : { skipped: 'this Chromium has no WebMCP (needs a flag)', badgeShown: await p.locator('.agent-badge').count() }; }
console.log(JSON.stringify(r, null, 1)); await b.close();
