// First run on an empty home (no jobs, no facts, no folders given): what does a new person see, and can they get to
// a scored list by picking two files in the page? Also checks the empty states name a next step.
import { chromium } from 'playwright-core';
const [out, jobs, facts] = process.argv.slice(2);
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
const p = await ctx.newPage(); const r = {};
await p.goto('http://127.0.0.1:4190/'); await p.waitForSelector('.start');
r.landsOn = new URL(p.url()).hash; r.title = await p.locator('h1').innerText();
await p.screenshot({ path: `${out}/firstrun-1-welcome.png` });
for (const h of ['#/today', '#/facts', '#/facts/all', '#/applications', '#/find']) {
  await p.goto('http://127.0.0.1:4190/' + h); await p.waitForTimeout(700);
  const card = p.locator('.empty'); const n = await card.count();
  r['empty ' + h] = n ? { title: await card.locator('h2').innerText(), nextStep: await card.locator('a.btn, button').count() > 0 } : { text: (await p.locator('#count').innerText().catch(() => '')) };
  await p.screenshot({ path: `${out}/firstrun-empty-${h.replace(/\W+/g, '')}.png` });
}
await p.goto('http://127.0.0.1:4190/#/start'); await p.waitForSelector('.start');
await p.locator('input[data-add=jobs]').setInputFiles(jobs); await p.waitForFunction(() => /jobs added\./.test(document.body.innerText), null, { timeout: 15000 });
r.afterJobs = await p.locator('.said').innerText();
await p.locator('input[data-add=facts]').setInputFiles(facts); await p.waitForFunction(() => /facts added/.test(document.body.innerText), null, { timeout: 15000 });
r.afterFacts = await p.locator('.said').innerText();
await p.screenshot({ path: `${out}/firstrun-2-added.png` });
await p.locator('a[href="#/today"].big').tap(); await p.waitForSelector('.job');
r.jobsOnToday = await p.locator('.job').count();
await p.screenshot({ path: `${out}/firstrun-3-today.png` });
// a wrong file says what is wrong
await p.goto('http://127.0.0.1:4190/#/start'); await p.waitForSelector('.start');
await p.locator('input[data-add=jobs]').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
await p.waitForFunction(() => /did not work/.test(document.body.innerText), null, { timeout: 15000 });
r.wrongFile = await p.locator('.said').innerText();
console.log(JSON.stringify(r, null, 1));
await b.close();
