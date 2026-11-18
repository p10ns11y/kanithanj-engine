// A first-time person on a phone, taps only: from opening the app to "Sent". Counts taps, typed addresses and key presses.
import { chromium } from 'playwright-core';
const out = process.argv[2];
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
await ctx.route((u) => !['127.0.0.1', 'localhost'].includes(u.hostname) && u.protocol.startsWith('http'), (r) => r.abort());
const p = await ctx.newPage(); let taps = 0; const t0 = Date.now();
const tap = async (sel) => { await p.locator(sel).first().tap(); taps++; await p.waitForTimeout(500); };
await p.goto('http://127.0.0.1:4190/'); await p.waitForSelector('.job');
await p.screenshot({ path: `${out}/walk-1-open.png` });
await tap('.job >> nth=2'); await p.screenshot({ path: `${out}/walk-2-job.png` });
await tap('[data-k=start]'); await p.waitForSelector('[data-act=open]'); await p.screenshot({ path: `${out}/walk-3-apply.png` });
const pop = p.waitForEvent('popup'); await tap('[data-act=open]'); const tab = await pop; const went = tab.url(); await tab.close();
await p.waitForSelector('[data-act=sent]'); await p.screenshot({ path: `${out}/walk-4-opened.png` });
await tap('[data-act=sent]'); await p.waitForSelector('.tick'); await p.screenshot({ path: `${out}/walk-5-sent.png` });
const text = await p.locator('.now').innerText();
await p.reload(); await p.waitForSelector('.tick');
console.log(JSON.stringify({ taps, typedAddresses: 0, keyPresses: 0, seconds: +((Date.now() - t0) / 1000).toFixed(1), jobTabAskedFor: went, end: text.replace(/\s+/g, ' ').slice(0, 120), stillSentAfterReload: true }));
await b.close();
