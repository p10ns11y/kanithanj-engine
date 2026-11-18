// Build check for the optional WebMCP agent surface. Reads proto/dist (or the dir given as the first argument,
// e.g. live/dist) and asserts, for every html page there: the surface stays in one lazy chunk, out of each page's
// entry chunk; ui-sdk (an optional extra) is only ever in lazy chunks; and a confirm page, if present, statically loads nothing of the surface.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, basename, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = process.argv[2] ?? fileURLToPath(new URL('../proto/dist', import.meta.url));
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
const rel = (f) => relative(dist, f);
let failed = false;
const check = (ok, label, detail) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok || !detail ? '' : `: ${detail}`}`);
  if (!ok) failed = true;
};

if (!existsSync(join(dist, 'index.html'))) {
  console.error(`FAIL no index.html in ${dist}; build it first (npm run build:web or npm run build:live)`);
  process.exit(1);
}
const files = walk(dist);
const text = new Map(files.map((f) => [f, readFileSync(f, 'latin1')]));
const chunks = files.filter((f) => f.endsWith('.js') && rel(f).split(/[\\/]/)[0] === 'assets');
const chunk = (ref) => chunks.find((f) => basename(f) === basename(ref.split(/[?#]/)[0]));
const attr = (tag, name) => tag.match(new RegExp(`\\b${name}\\s*=\\s*["']?([^"'\\s>]+)`, 'i'))?.[1];
const tags = (html, name) => html.match(new RegExp(`<${name}\\b[^>]*>`, 'gi')) ?? [];

const pages = readdirSync(dist).filter((f) => f.endsWith('.html')).sort().map((name) => {
  const html = text.get(join(dist, name));
  const src = attr(tags(html, 'script').find((t) => /\btype\s*=\s*["']?module/i.test(t) && /\bsrc\s*=/i.test(t)) ?? '', 'src');
  const preload = tags(html, 'link').filter((t) => /\brel\s*=\s*["']?modulepreload/i.test(t)).map((t) => attr(t, 'href')).filter(Boolean);
  return { name, src, entry: src && chunk(src), preload };
});
const entries = pages.map((p) => p.entry);

for (const p of pages) {
  check(!!p.entry, `${p.name}: entry chunk found`, `module script src=${p.src ?? 'none'}`);
  check(!!p.entry && !text.get(p.entry).includes('registerTool'), `${p.name}: entry chunk has no registerTool`, p.entry ? rel(p.entry) : 'no entry chunk');
}
const reg = chunks.filter((f) => text.get(f).includes('registerTool'));
check(reg.length === 1 && !entries.includes(reg[0]), 'registerTool is in exactly one chunk, and not an entry',
  reg.length ? `found in ${reg.map((f) => rel(f) + (entries.includes(f) ? ' (entry)' : '')).join(', ')}` : 'found in no chunk; the agent surface was not built');
// ui-sdk is an optional extra: its elements (ui-tooltip) may only be in lazy chunks, never in an entry chunk, never
// preloaded by a page and never named in a page's HTML. So a page that does not turn the extra on never loads it,
// and if the lazy chunk is missing or fails to load the page is unchanged (the loader is src/live/extras.ts).
const SDK = /ui-tooltip|@ui-sdk/;
const sdk = files.filter((f) => SDK.test(text.get(f)));
const sdkBad = sdk.filter((f) => !chunks.includes(f) || entries.includes(f));
check(sdkBad.length === 0, `ui-sdk is only in lazy chunks (${sdk.length} file(s))`, sdkBad.map(rel).join(', '));
const pre = pages.filter((p) => p.preload.some((h) => { const c = chunk(h); return c && SDK.test(text.get(c)); }));
check(pre.length === 0, 'no page preloads a ui-sdk chunk', pre.map((p) => p.name).join(', '));
// Every static import reachable from an entry chunk must be free of ui-sdk too.
const reach = new Set(), q = [...entries];
while (q.length) { const f = q.pop(); if (!f || reach.has(f)) continue; reach.add(f); for (const m of text.get(f).matchAll(/\b(?:import|from)\s*["']([^"']+\.js)["']/g)) q.push(chunk(m[1])); }
const stat = [...reach].filter((f) => SDK.test(text.get(f)));
check(stat.length === 0, `no statically loaded chunk holds ui-sdk (${reach.size} checked)`, stat.map(rel).join(', '));

// The confirm page (profile claims) gets nothing: follow its entry, modulepreload links and static imports only.
const confirm = pages.find((p) => p.name === 'confirm.html');
if (confirm) {
  const seen = new Set(), todo = [confirm.entry, ...confirm.preload.map(chunk)];
  while (todo.length) {
    const f = todo.pop();
    if (!f || seen.has(f)) continue;
    seen.add(f);
    for (const m of text.get(f).matchAll(/\b(?:import|from)\s*["']([^"']+\.js)["']/g)) todo.push(chunk(m[1]));
  }
  const bad = [...seen].filter((f) => /agent-badge|today_nav/.test(text.get(f)));
  check(!!confirm.entry && bad.length === 0, `confirm.html: no agent-badge or today_nav in its ${seen.size} static chunk(s)`, bad.map(rel).join(', ') || 'no entry chunk');
}

process.exit(failed ? 1 : 0);
