// Evidence for the redesign rubric: the same generic measurements on any build of the lab.
//   node measure.mjs <config.mjs> <outDir>
// config exports: base, screens: [{ name, path, steps?: async (page) => void }]
// For each screen at desktop/phone x light/dark: screenshot; at each: horizontal overflow, tap target sizes,
// axe-core violations, jargon words, hard-to-read text sizes; with reduced motion: running animations.
import { chromium } from 'playwright-core';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const require = createRequire(import.meta.url);
const axeSrc = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const cfg = await import(resolve(process.argv[2]));
const out = resolve(process.argv[3]); mkdirSync(out, { recursive: true });

// Words a person who has never used a terminal or this app would not know (fixed list, same for before and after).
export const JARGON = ['NORMAL', 'INSERT', 'j/k', 'gq', 'gp', 'gt', 'Ctrl-r', ':listen', ':ptt', 'ptt', 'cmdline', 'WebMCP', 'predicate', 'declared',
  'superseded', 'tier', 'readback', 'pipeline', 'indexed', '(index)', 'PACK', '.md', 'cv:', 'uses:', 'statement', 'env', 'localhost', 'stdout', 'regex',
  'passed filters', 'claim_', 'needs_yes', 'not_found', 'remote-anywhere', 'undated', 'veto', 'ATS', 'v0', 'null', 'undefined', 'NaN'];

const VIEWS = [['desktop', 1280, 860], ['phone', 375, 812]];
const browser = await chromium.launch();
const report = [];
for (const [vname, w, h] of VIEWS) for (const scheme of ['light', 'dark']) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, hasTouch: vname === 'phone', isMobile: vname === 'phone', reducedMotion: 'no-preference' });
  // Nothing leaves this machine during a measurement: any request to another host is dropped.
  await ctx.route((u) => !['127.0.0.1', 'localhost'].includes(u.hostname) && u.protocol.startsWith('http'), (r) => r.abort());
  const tag = `${vname}-${scheme}`;
  for (const s of cfg.screens) {
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.goto(cfg.base + (typeof s.path === 'function' ? s.path(tag) : s.path)); await page.waitForTimeout(500);
    try { if (s.steps) await s.steps(page, tag); } catch (e) { errors.push('steps: ' + String(e).slice(0, 200)); }
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${out}/${s.name}-${vname}-${scheme}.png`, fullPage: vname !== 'phone' });
    const m = await page.evaluate((JARGON) => {
      const vis = (el) => { const r = el.getBoundingClientRect(), c = getComputedStyle(el); return r.width > 0 && r.height > 0 && c.visibility !== 'hidden' && c.display !== 'none'; };
      const acts = [...document.querySelectorAll('a[href], button, input, select, textarea, [role=button], [role=tab], [role=link], summary')].filter((e) => vis(e) && !e.disabled);
      const size = (e) => { const t = (e.type === 'checkbox' || e.type === 'radio') && e.closest('label') ? e.closest('label') : e; const r = t.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; };
      const sizes = acts.map(size);
      const text = document.body.innerText;
      const jargon = {}; for (const j of JARGON) { const n = text.split(j).length - 1; if (n) jargon[j] = n; }
      let small = 0, total = 0;
      const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = tw.nextNode(); n; n = tw.nextNode()) { const t = n.textContent.trim(); if (!t || !n.parentElement || !vis(n.parentElement)) continue; total += t.length; if (parseFloat(getComputedStyle(n.parentElement).fontSize) < 12) small += t.length; }
      return { overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth, targets: sizes.length, t44: sizes.filter(([a, b]) => a >= 44 && b >= 44).length, t24: sizes.filter(([a, b]) => a >= 24 && b >= 24).length,
        jargon, words: text.split(/\s+/).length, smallTextShare: total ? +(small / total).toFixed(3) : 0, landmarks: document.querySelectorAll('nav, [role=navigation]').length, h1: document.querySelectorAll('h1').length, title: document.title };
    }, JARGON);
    await page.evaluate(axeSrc);
    const axe = await page.evaluate(async () => { const r = await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] }); return r.violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length })); });
    try { if (s.cleanup) await s.cleanup(page, tag); } catch { /* best effort */ }
    report.push({ screen: s.name, view: vname, scheme, ...m, axe, errors });
    await page.close();
  }
  await ctx.close();
}
// Reduced motion: no animation or transition may still be running or be longer than 0.01s on any element.
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, reducedMotion: 'reduce' });
  await ctx.route((u) => !['127.0.0.1', 'localhost'].includes(u.hostname) && u.protocol.startsWith('http'), (r) => r.abort());
  for (const s of cfg.screens) {
    const page = await ctx.newPage(); await page.goto(cfg.base + (typeof s.path === 'function' ? s.path('reduced') : s.path)); await page.waitForTimeout(300);
    try { if (s.steps) await s.steps(page, 'reduced'); } catch { /* reported above */ }
    await page.waitForTimeout(300);
    const moving = await page.evaluate(() => { let n = 0; for (const el of document.querySelectorAll('*')) { const c = getComputedStyle(el); const d = (v) => Math.max(...v.split(',').map((x) => parseFloat(x) * (x.includes('ms') ? 0.001 : 1) || 0)); if (d(c.transitionDuration) > 0.011 || (c.animationName !== 'none' && d(c.animationDuration) > 0.011)) n++; } return { styled: n, running: document.getAnimations().filter((a) => a.playState === 'running').length }; });
    try { if (s.cleanup) await s.cleanup(page, 'reduced'); } catch { /* best effort */ }
    report.push({ screen: s.name, view: 'reduced-motion', ...moving });
    await page.close();
  }
  await ctx.close();
}
await browser.close();
writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 1));
// Summary
const rows = report.filter((r) => r.view !== 'reduced-motion');
const sum = (f) => rows.reduce((a, r) => a + f(r), 0);
const jar = {}; for (const r of rows.filter((r) => r.view === 'desktop' && r.scheme === 'light')) for (const [k, v] of Object.entries(r.jargon)) jar[k] = (jar[k] ?? 0) + v;
const axeBy = {}; for (const r of rows) for (const v of r.axe) axeBy[`${v.impact}:${v.id}`] = (axeBy[`${v.impact}:${v.id}`] ?? 0) + v.n;
const phone = rows.filter((r) => r.view === 'phone');
const summary = {
  screens: cfg.screens.length,
  jargonHitsDesktopLight: Object.values(jar).reduce((a, b) => a + b, 0), jargonKinds: Object.keys(jar).length, jargon: jar,
  axeViolationNodes: sum((r) => r.axe.reduce((a, v) => a + v.n, 0)), axe: axeBy,
  phoneOverflowScreens: phone.filter((r) => r.overflowX > 1).map((r) => `${r.screen}/${r.scheme}:${r.overflowX}`),
  phoneTargets: phone.reduce((a, r) => a + r.targets, 0), phoneT44: phone.reduce((a, r) => a + r.t44, 0), phoneT24: phone.reduce((a, r) => a + r.t24, 0),
  smallTextShareMax: Math.max(...rows.map((r) => r.smallTextShare)),
  navLandmarkScreens: rows.filter((r) => r.view === 'desktop' && r.scheme === 'light' && r.landmarks > 0).length,
  reducedMotion: report.filter((r) => r.view === 'reduced-motion').map((r) => `${r.screen}: styled ${r.styled}, running ${r.running}`),
  pageErrors: rows.flatMap((r) => r.errors.map((e) => `${r.screen}/${r.view}/${r.scheme}: ${e}`)).slice(0, 20),
};
writeFileSync(`${out}/summary.json`, JSON.stringify(summary, null, 1));
console.log(JSON.stringify(summary, null, 1));
