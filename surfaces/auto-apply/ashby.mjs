#!/usr/bin/env node
// Ashby apply-form filler. DEFAULT IS DRY-RUN: fills from the approved pack, stops BEFORE Submit,
// takes a full-page screenshot, exits. Live needs --live AND KANITHANJ_LIVE_SUBMIT=1 AND a gate pass
// (approved signed manifest entry + rails + ledger). Field values are never printed.
//
//   node ashby.mjs --pack <dir> --url <ashby form url> [--cv <pdf>] [--ledger <jsonl>]
//                  [--manifest <json>] [--out <dir>] [--live]
// Exit: 0 filled (dry-run) / submitted (live), 1 error, 2 gate stop, 3 form mismatch.
import { spawnSync } from "node:child_process";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { launch } from "./lib/browser.mjs";
import { plan } from "./lib/map.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const ALLOWED_HOSTS = new Set(["jobs.ashbyhq.com", "127.0.0.1", "localhost"]);
const CAPTCHA = 'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="challenges.cloudflare"], .g-recaptcha, .h-captcha, .cf-turnstile, [data-sitekey]';

function args(argv) {
  const o = { live: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--live") o.live = true;
    else if (a.startsWith("--")) o[a.slice(2)] = argv[++i];
  }
  return o;
}
let browser = null;
const emit = async (r, code) => {
  console.log(JSON.stringify(r));
  if (browser) await browser.close().catch(() => {});
  process.exit(code);
};
const die = (m) => { console.error(m); process.exit(1); };

const o = args(process.argv.slice(2));
if (!o.pack || !o.url) die("usage: ashby.mjs --pack <dir> --url <form url> [--cv pdf] [--ledger jsonl] [--manifest json] [--out dir] [--live]");
const url = new URL(o.url);
if (url.protocol !== "file:" && !ALLOWED_HOSTS.has(url.hostname)) die(`host ${url.hostname} not allowed (Ashby or local fixture only)`);
const pack = resolve(o.pack);
const out = resolve(o.out || join(here, "out"));
mkdirSync(out, { recursive: true });
const bin = process.env.KANITHANJ_APPLY_BIN || join(here, "../../target/debug/kanithanj-apply");
const mode = o.live ? "live" : "dry-run";
const report = { mode, pack: pack.split("/").pop(), url: url.origin + url.pathname, submitted: false, filled: [], stops: [], screenshot: null };

// 1. Gate: kill switch, ledger duplicate, rails; live also env + signed approval.
const gargs = ["gate", "--pack", pack];
if (o.ledger) gargs.push("--ledger", o.ledger);
if (o.manifest) gargs.push("--manifest", o.manifest);
if (o.live) gargs.push("--live");
const g = spawnSync(bin, gargs, { encoding: "utf8" });
if (g.status !== 0) {
  let gate = null;
  try { gate = JSON.parse(g.stdout); } catch {}
  if (!gate) die(`gate error: ${g.stderr.trim()}`);
  await emit({ ...report, stops: gate.stops }, 2);
}

// 2. Approved answers (local file in the pack; never printed).
const af = ["answers.local.json", "answers.json"].map((f) => join(pack, f)).find(existsSync);
if (!af) await emit({ ...report, stops: ["pack has no answers.local.json / answers.json"] }, 3);
const answers = JSON.parse(readFileSync(af, "utf8"));
const cv = o.cv ? resolve(o.cv) : answers.resume ? join(pack, answers.resume) : null;
if (cv && !existsSync(cv)) await emit({ ...report, stops: [`CV not found: ${cv.split("/").pop()}`] }, 3);

browser = await launch();
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await page.goto(url.href, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".ashby-application-form-field-entry", { timeout: 15000 });

  // 3. Read the form as it is now.
  const read = await page.evaluate((CAPTCHA) => {
    const entries = [...document.querySelectorAll(".ashby-application-form-field-entry")];
    const fields = entries.map((e, i) => {
      e.setAttribute("data-kk", String(i));
      const t = e.querySelector(".ashby-application-form-question-title");
      const raw = (t ? t.textContent : "").trim();
      const ctl = e.querySelector("input:not([type=hidden]), textarea, select");
      const type = ctl ? (ctl.tagName === "INPUT" ? ctl.type : ctl.tagName.toLowerCase()) : "unknown";
      const kind = ["text", "email", "url", "tel", "textarea", "select", "radio", "checkbox", "file"].includes(type) ? type : "unknown";
      const options = kind === "radio" ? [...e.querySelectorAll("input[type=radio]")].map((r) => r.value)
        : kind === "select" ? [...ctl.options].map((x) => x.textContent.trim()).filter(Boolean) : undefined;
      const required = raw.includes("*") || !!e.querySelector(".req, [required], [aria-required=true]");
      return { idx: i, label: raw.replace(/\*/g, "").trim(), required, kind, options };
    });
    const stray = [...document.querySelectorAll("form input:not([type=hidden]):not([type=submit]), form textarea, form select")]
      .filter((x) => !x.closest(".ashby-application-form-field-entry")).length;
    return { fields, stray, captcha: !!document.querySelector(CAPTCHA) };
  }, CAPTCHA);

  const p = plan(read.fields, answers, { cv });
  const stops = [...p.stops];
  if (read.captcha) stops.push("captcha present: hand to you, no solving");
  if (read.stray) stops.push(`${read.stray} unexpected control(s) outside known field entries`);
  if (read.fields.some((f) => f.kind === "unknown")) stops.push("field of unknown type");
  if (stops.length) await emit({ ...report, stops }, 3);

  // 4. Fill exactly the planned values.
  for (const s of p.steps) {
    const f = read.fields.find((x) => x.label === s.label);
    const e = page.locator(`[data-kk="${f.idx}"]`);
    if (s.kind === "file") await e.locator("input[type=file]").setInputFiles(s.file);
    else if (s.kind === "radio") await e.locator(`input[type=radio][value="${s.value.replace(/"/g, '\\"')}"]`).check();
    else if (s.kind === "select") await e.locator("select").selectOption({ label: s.value });
    else await e.locator("input, textarea").first().fill(s.value);
    report.filled.push({ label: s.label, kind: s.kind, key: s.key || "resume" });
  }

  // 5. Read back and compare (form-diff after fill).
  const back = await page.evaluate(() => [...document.querySelectorAll("[data-kk]")].map((e) => {
    const c = e.querySelector("input:checked") || e.querySelector("input, textarea, select");
    return { idx: Number(e.dataset.kk), value: c ? (c.type === "file" ? String(c.files.length) : c.value) : "" };
  }));
  for (const s of p.steps) {
    const f = read.fields.find((x) => x.label === s.label);
    const v = back.find((b) => b.idx === f.idx).value;
    if (s.kind === "file" ? v !== "1" : s.kind === "select" ? !v : v !== s.value) stops.push(`read-back mismatch on ${JSON.stringify(s.label)}`);
  }
  const submit = page.locator('button[type=submit], button:has-text("Submit Application")').first();
  if (!(await submit.count())) stops.push("Submit button not found");
  report.screenshot = join(out, `${report.pack}-filled.png`);
  await page.screenshot({ path: report.screenshot, fullPage: true });
  if (stops.length) await emit({ ...report, stops }, 3);

  if (!o.live) {
    report.submitted = (await page.evaluate(() => document.body.dataset.submitted === "yes"));
    await emit(report, 0); // DRY-RUN: stop before Submit.
  }

  // 6. LIVE path (never run in development). Gate already required env + approval + rails.
  if (process.env.KANITHANJ_LIVE_SUBMIT !== "1") await emit({ ...report, stops: ["live refused: env"] }, 2);
  await submit.click();
  await page.waitForLoadState("networkidle", { timeout: 30000 }).catch(() => {});
  report.submitted = true;
  report.confirmation = join(out, `${report.pack}-confirmation.png`);
  await page.screenshot({ path: report.confirmation, fullPage: true });
  const t = new Date(), off = -t.getTimezoneOffset(), z = (n) => String(Math.abs(n)).padStart(2, "0");
  const stamp = `${t.getFullYear()}-${z(t.getMonth() + 1)}-${z(t.getDate())}T${z(t.getHours())}:${z(t.getMinutes())}:${z(t.getSeconds())}${off >= 0 ? "+" : "-"}${z(Math.trunc(off / 60))}:${z(off % 60)}`;
  const rec = spawnSync(bin, ["record", "--pack", pack, "--ledger", o.ledger, "--manifest", o.manifest, "--submit-time", stamp,
    "--ensembly-bin", process.env.ENSEMBLY_BIN || "ensembly"], { encoding: "utf8" });
  report.ledger = rec.status === 0 ? "appended" : `append FAILED (mark unknown, verify by email): ${rec.stderr.trim()}`;
  await emit(report, rec.status === 0 ? 0 : 1);
} finally {
  await browser.close().catch(() => {});
}
