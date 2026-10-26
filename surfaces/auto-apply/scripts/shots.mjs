// Screenshot a local preview page at desktop and mobile widths: node scripts/shots.mjs <html> <outdir> [approveN]
import { launch } from "../lib/browser.mjs";
import { pathToFileURL } from "node:url";
import { mkdirSync } from "node:fs";

const [html, out = "out", approve = "2"] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const b = await launch();
for (const [name, vp] of [["desktop", { width: 1440, height: 1000 }], ["mobile", { width: 390, height: 844 }]]) {
  const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: name === "mobile" ? 2 : 1 });
  const p = await ctx.newPage();
  await p.route(/^https?:/, (r) => r.abort()); // prove no network assets are needed
  await p.goto(pathToFileURL(html).href);
  const n = Number(approve);
  for (let i = 0; i < n; i++) await p.locator(".card").nth(i).locator(".ap").click();
  await p.locator(".card").nth(n).locator(".sk").click();
  await p.locator(".card").nth(0).locator("summary").click();
  await p.screenshot({ path: `${out}/preview-${name}.png` });
  await p.screenshot({ path: `${out}/preview-${name}-full.png`, fullPage: true });
  await ctx.close();
}
await b.close();
console.log(`shots -> ${out}`);
