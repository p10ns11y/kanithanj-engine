// Keyboard: accelerators still work, Tab is the browser's, a stray Enter cannot answer a final question.
import { chromium } from 'playwright-core';
const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1280, height: 860 } })).newPage(); const r = {};
await p.goto('http://127.0.0.1:4190/#/today'); await p.waitForSelector('.job');
const cur = () => p.evaluate(() => [...document.querySelectorAll('.job')].findIndex((e) => e.hasAttribute('aria-current')));
await p.keyboard.press('g'); await p.keyboard.press('g'); await p.waitForTimeout(300);
await p.keyboard.press('j'); await p.keyboard.press('j'); await p.waitForTimeout(400); r.jMovesTo = await cur();
await p.keyboard.press('Tab'); await p.waitForTimeout(200); r.tabFocus = await p.evaluate(() => document.activeElement?.tagName + ':' + (document.activeElement?.textContent || '').trim().slice(0, 20));
await p.keyboard.press('?'); await p.waitForTimeout(300); r.helpOpens = await p.locator('#sheet[open] .keytable').count() === 1; await p.keyboard.press('Escape');
await p.goto('http://127.0.0.1:4190/#/facts'); await p.waitForSelector('.fact'); await p.locator('main').click({ position: { x: 5, y: 5 } });
await p.keyboard.press('n'); await p.keyboard.press('Enter'); await p.waitForTimeout(900);
r.strayEnterAfterN = { dialogStillOpen: await p.locator('#ask[open]').count() === 1, question: await p.locator('#ask-q').innerText() };
await p.keyboard.press('Escape'); await p.waitForTimeout(500); r.escCloses = await p.locator('#ask[open]').count() === 0; r.said = await p.locator('#said').innerText();
r.toCheckStill = await p.locator('.fact').count();
await p.locator('[data-k="yes-0"]').click(); await p.waitForTimeout(500); r.afterYes = await p.locator('#said').innerText(); 
await p.locator('[data-k=undo]').click(); await p.waitForTimeout(500); r.afterUndo = await p.locator('#said').innerText(); r.backTo = await p.locator('.fact').count();
await p.reload(); await p.waitForSelector('.fact'); r.reloadStaysOn = new URL(p.url()).hash + ' / ' + await p.locator('h1').innerText() + ' / tab ' + await p.locator('#nav [aria-current]').innerText();
console.log(JSON.stringify(r, null, 1)); await b.close();
