import { chromium } from 'playwright-core';
const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 375, height: 812 } }); const p = await ctx.newPage();
await p.goto('http://127.0.0.1:4190/#/today'); await p.waitForSelector('.job');
await ctx.route('**/api/**', (r) => r.abort()); await p.locator('.job').nth(1).click(); await p.waitForTimeout(600);
console.log(JSON.stringify({ banner: (await p.locator('#banner').innerText()).replace(/\s+/g, ' '), listStillThere: await p.locator('.job').count() }));
await ctx.unroute('**/api/**'); await p.locator('[data-retry]').click(); await p.waitForTimeout(900);
console.log(JSON.stringify({ afterRetry: (await p.locator('#banner').innerText()).slice(0, 12) })); await b.close();
