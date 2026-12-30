#!/usr/bin/env node
// Ashby apply-form filler. DEFAULT IS DRY-RUN: fills from the approved pack, stops BEFORE Submit,
// takes a full-page screenshot, exits. Live needs --live AND KANITHANJ_LIVE_SUBMIT=1 AND a gate pass
// (approved signed manifest entry + rails + ledger). Field values are never printed.
//
//   node ashby.mjs --pack <dir> --url <ashby form url> [--cv <pdf>] [--ledger <jsonl>]
//                  [--manifest <json>] [--key <approval.key>] [--audits <company-audits.jsonl>] [--out <dir>] [--live | --inspect] [--timeout ms]
// --inspect: load, enumerate fields, compare with the answers file, screenshot the UNFILLED form,
//            exit without touching any input (no typing, no upload, no clicks).
// Exit: 0 filled (dry-run) / submitted (live) / inspected, 1 error, 2 gate stop, 3 form mismatch,
//       4 inspect: no Ashby form found (selector failure), 5 live: clicked but no confirmation seen
//       (submitted "unknown", nothing recorded, lock kept, report.record_manually for a person).
import { spawnSync } from "node:child_process";
import { readFileSync, existsSync, mkdirSync, writeFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { launch } from "./lib/browser.mjs";
import { plan } from "./lib/map.mjs";
import { fetchFormDefinition, fieldsFromApi, mergeFields } from "./lib/ashby-form.mjs";
import { loadCv } from "./lib/cvfile.mjs";
import { applyBin, liveBin, liveBinProblem } from "./lib/targetdir.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const ASHBY = "jobs.ashbyhq.com";
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);
const CAPTCHA = 'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="challenges.cloudflare"], .g-recaptcha, .h-captcha, .cf-turnstile, [data-sitekey]';

function args(argv) {
  const o = { live: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--live") o.live = true;
    else if (a === "--inspect") o.inspect = true;
    else if (a === "--test-fixture") o.testFixture = true; // TESTS ONLY: allow a local fixture page
    else if (a.startsWith("--")) o[a.slice(2)] = argv[++i];
  }
  return o;
}
let browser = null;
let lock = null; // { token, keep } while this run holds the submit lock (live only)
// Idempotent; honours keep (after the click). Also runs on every process exit, die() included.
const releaseLock = () => {
  if (lock && !lock.keep) spawnSync(bin, ["lock", "release", "--ledger", o.ledger, "--token", lock.token], { encoding: "utf8" });
  if (lock && !lock.keep) lock = null;
};
process.on("exit", releaseLock);
const emit = async (r, code) => {
  console.log(JSON.stringify(r));
  if (browser) await browser.close().catch(() => {});
  releaseLock();
  process.exit(code);
};
// Canonical posting key, same rule as the Rust ledger::link_key: keep job query
// keys, drop tracking and fragment, trailing / and /application.
const JOB_QUERY_KEYS = ["ashby_jid", "career_job_req_id", "gh_jid", "jid", "job_id", "jobid", "req", "reqid", "requisitionid"];
export function linkKey(u) {
  const x = new URL(u);
  const path = x.pathname.replace(/\/+$/, "").replace(/\/application$/, "").replace(/\/+$/, "");
  const kept = [];
  const seen = new Set();
  for (const [raw, value] of x.searchParams.entries()) {
    const key = raw.toLowerCase();
    if (!JOB_QUERY_KEYS.includes(key) || !value || seen.has(key)) continue;
    kept.push([key, value]);
    seen.add(key);
  }
  kept.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const query = kept.map(([k, v]) => `${k}=${v}`).join("&");
  return `${x.protocol}//${x.host.toLowerCase()}${path}${query ? `?${query}` : ""}`;
}
const die = (m) => { console.error(m); releaseLock(); process.exit(1); };

const o = args(process.argv.slice(2));
if (!o.pack || !o.url) die("usage: ashby.mjs --pack <dir> --url <form url> [--cv pdf] [--ledger jsonl] [--manifest json] [--out dir] [--live]");
if (!process.env.HOME || !process.env.HOME.startsWith("/")) die("HOME is unset or not absolute: refusing to run");
if (o["test-pause-before-click"] && !o.testFixture) die("--test-pause-before-click is for tests (--test-fixture) only");
const url = new URL(o.url);
const isLocal = url.protocol === "file:" || LOCAL_HOSTS.has(url.hostname);
if (!isLocal && url.hostname !== ASHBY) die(`host ${url.hostname} not allowed (Ashby only)`);
if (isLocal && !o.testFixture) die("local or file: pages need --test-fixture (tests only)");
const pack = resolve(o.pack);
const out = resolve(o.out || join(here, "out"));
mkdirSync(out, { recursive: true });
// --live trusts the gate binary's JSON (approval, rails, company audit), so it never takes the
// override; dry-run and inspect may (tests, local builds).
if (o.live && process.env.KANITHANJ_APPLY_BIN) die("live refused: KANITHANJ_APPLY_BIN override is not allowed with --live; unset it to use target/debug/kanithanj-apply");
// --live also ignores no build-folder setting: CARGO_TARGET_DIR would be a second way to swap the binary.
if (o.live && process.env.CARGO_TARGET_DIR) die("live refused: CARGO_TARGET_DIR is set; --live only runs <checkout>/target/debug/kanithanj-apply, so unset it");
if (o.live) { const bad = liveBinProblem(join(here, "../..")); if (bad) die(`live refused: ${bad}`); }
var bin = o.live ? liveBin(join(here, "../..")) : process.env.KANITHANJ_APPLY_BIN || applyBin(process.env, join(here, "../.."));
if (o.live && o.inspect) die("--live and --inspect are exclusive");
const mode = o.inspect ? "inspect" : o.live ? "live" : "dry-run";
const report = { mode, pack: pack.split("/").pop(), url: url.origin + url.pathname, submitted: false, filled: [], stops: [], screenshot: null };

// Answers: in the pack, else ~/.kanithanj/answers/<pack>/ (for packs that sit inside a git repo).
export function findAnswers(packDir, home = process.env.HOME || homedir()) {
  const id = packDir.split("/").pop();
  return [join(packDir, "answers.local.json"), join(packDir, "answers.json"), join(home, ".kanithanj/answers", id, "answers.local.json")].find(existsSync);
}

// 1. Gate: kill switch, ledger duplicate, rails; live also env + signed approval.
//    Inspect only reads a public page, so it honours the kill files but skips ledger/rails.
const home = process.env.HOME || homedir();
// Live submits only what the approval covers: files inside the signed, hashed pack folder.
// (Chosen over hashing extra files into the entry: one rule, no second hash to keep in sync.)
const afEarly = findAnswers(pack, home);
if (o.live) {
  const outside = [];
  if (o.cv) outside.push("--cv overrides the pack CV: not covered by the approval");
  if (afEarly && !afEarly.startsWith(pack + "/")) outside.push(`answers file is outside the pack (${afEarly.replace(home, "~")}): copy it into the pack and re-approve`);
  if (outside.length) await emit({ ...report, stops: outside.map((m) => `live refused: ${m}`) }, 2);
  // one live run per ledger from gate through click to record
  if (o.ledger) {
    const l = spawnSync(bin, ["lock", "acquire", "--ledger", o.ledger], { encoding: "utf8" });
    if (l.status !== 0) await emit({ ...report, stops: [`live refused: ${l.stderr.trim()}`] }, 2);
    lock = { token: l.stdout.trim(), keep: false };
  }
}
// fail closed: only "does not exist" counts as not killed; any other error counts as killed
const killed = (f) => { try { statSync(f); return true; } catch (e) { return e.code !== "ENOENT"; } };
if (o.inspect && [join(home, ".kanithanj/KILL"), "/workspace/ops/kanithanj/STOP"].some(killed)) {
  console.log(JSON.stringify({ ...report, stops: ["kill switch present"] }));
  process.exit(2);
}
const gargs = ["gate", "--pack", pack];
if (o.ledger) gargs.push("--ledger", o.ledger);
if (o.manifest) gargs.push("--manifest", o.manifest);
if (o.key) gargs.push("--key", o.key);
// company audit store (else the gate uses $KANITHANJ_AUDITS or `ensembly apps audit status`); fail closed
if (o.audits) gargs.push("--audits", o.audits);
if (o.live) gargs.push("--live");
if (lock) gargs.push("--lock-token", lock.token);
const g = o.inspect ? { status: 0 } : spawnSync(bin, gargs, { encoding: "utf8" });
let gate = null;
if (!o.inspect) {
  try { gate = JSON.parse(g.stdout); } catch {}
  if (!gate) die(`gate error: ${g.stderr.trim()}`);
  report.audit_store = gate.audit_store; // which company audit store the gate used
}
if (g.status !== 0) {
  if (gate.stops.some((x) => /company audit/.test(x))) console.error("refusing to start: company audit is not pass / reviewed flag");
  await emit({ ...report, stops: gate.stops }, 2);
}
// The form must be this pack's posting (and in live, the posting the signed approval names).
const postingCheck = (posting) => {
  const want = [gate.link, ...(o.live ? [gate.approved_link] : [])];
  if (!posting || want.some((w) => !w || linkKey(w) !== linkKey(posting)))
    return [`form ${posting || "(no posting id)"} is not the pack's posting ${gate.link}${o.live ? ` / approved ${gate.approved_link}` : ""}`];
  return [];
};
// The page must still be at the URL we were given (no redirect, no history change) and, for a
// real page, that URL must be the pack's approved posting.
const pageUrlCheck = (current, when) => {
  if (linkKey(current) !== linkKey(url.href)) return [`page URL ${when} is ${current}, not the requested ${url.href}: refuse`];
  return isLocal ? [] : postingCheck(current).map((m) => `page URL ${when}: ${m}`);
};
if (gate && !isLocal) {
  const bad = postingCheck(url.href);
  if (bad.length) await emit({ ...report, stops: bad }, 2);
  // a dry-run must not fill a real form for a pack the live gate would refuse
  if (!o.live && gate.live_blockers && gate.live_blockers.length)
    await emit({ ...report, stops: gate.live_blockers.map((b) => `live gate would refuse: ${b}`) }, 2);
}

// 2. Approved answers (local file in the pack; never printed).
const af = afEarly;
if (!af) await emit({ ...report, stops: ["no answers.local.json / answers.json in pack or ~/.kanithanj/answers/<pack>/"] }, 3);
report.answers_file = af;
const answers = JSON.parse(readFileSync(af, "utf8"));
const cv = o.cv ? resolve(o.cv) : answers.resume ? resolve(pack, answers.resume) : null;
// open-then-check: the in-pack rule holds for the bytes we upload, not just the path text
const cvLoad = cv ? loadCv(pack, cv, { inPackOnly: !!o.live }) : null;
if (cvLoad && cvLoad.stop) await emit({ ...report, stops: [cvLoad.stop] }, /^CV not found/.test(cvLoad.stop) ? 3 : 2);
const cvFile = cvLoad ? cvLoad.file : null;

browser = await launch();
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await page.goto(url.href, { waitUntil: "domcontentloaded" });
  if (gate) {
    const bad = pageUrlCheck(page.url(), "after load");
    if (bad.length) await emit({ ...report, stops: bad }, 2);
  }
  try {
    await page.waitForSelector(".ashby-application-form-field-entry", { timeout: Number(o.timeout || 15000) });
  } catch {
    if (!o.inspect) throw new Error("no .ashby-application-form-field-entry on page");
    report.screenshot = join(out, `${report.pack}-inspect.png`);
    await page.screenshot({ path: report.screenshot, fullPage: true });
    await emit({ ...report, fields: [], selector_failures: [`.ashby-application-form-field-entry not found within ${o.timeout || 15000} ms at ${report.url}`] }, 4);
  }

  // Local fixture (tests only): the page names the posting it imitates.
  if (gate && isLocal) {
    const bad = postingCheck(await page.getAttribute('meta[name="kk-posting"]', "content").catch(() => null));
    if (bad.length) await emit({ ...report, stops: bad }, 2);
  }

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
    // Whole document, not just <form>: real Ashby pages render radio groups and consents outside both.
    const strayEls = [...document.querySelectorAll('input:not([type=hidden]):not([type=submit]), textarea, select, [role=radio], [role=checkbox]')]
      .filter((x) => !x.closest(".ashby-application-form-field-entry"))
      .filter((x) => !x.closest('[id*="cookie" i], [class*="cookie" i], [aria-label*="cookie" i]'));
    const labelOf = (x) => {
      const fs = x.closest("fieldset");
      const lg = fs && fs.querySelector("legend");
      let t = lg ? lg.textContent : "";
      for (let n = x; !t && n && n !== document.body; n = n.parentElement) {
        const prev = n.previousElementSibling;
        if (prev && prev.textContent.trim() && !prev.querySelector("input")) t = prev.textContent;
      }
      return (t || x.getAttribute("aria-label") || x.name || "?").trim().replace(/\s+/g, " ").slice(0, 160);
    };
    const stray_labels = [...new Set(strayEls.map(labelOf))];
    return { fields, stray: strayEls.length, stray_labels, captcha: !!document.querySelector(CAPTCHA) };
  }, CAPTCHA);

  // Posting API wins on type, required, and options. DOM fields remain only when the API lacks them.
  // Inspect stays read-only: the posting query does not type, upload, or click.
  let apiFields = [];
  if (o["form-fixture"]) apiFields = fieldsFromApi(JSON.parse(readFileSync(resolve(o["form-fixture"]), "utf8")));
  else if (o.inspect && !isLocal) {
    try { apiFields = await fetchFormDefinition(url.href); } catch { apiFields = []; }
  }
  const fields = apiFields.length ? mergeFields(apiFields, read.fields) : read.fields;
  const p = plan(o.inspect ? fields : read.fields, answers, { cv: cvFile });
  if (o.inspect) {
    const mapped = new Set(p.steps.map((x) => x.label));
    const blank = (answers.leave_blank || []).map((b) => ` ${b.toLowerCase()} `);
    const isBlank = (l) => blank.some((b) => ` ${l.toLowerCase().replace(/[^a-z0-9/ -]/g, " ").replace(/\s+/g, " ")} `.includes(b));
    const un = fields.filter((f) => !mapped.has(f.label));
    delete report.filled;
    report.fields = fields.map(({ label, kind, required, options }) => ({ label, kind, required, options }));
    report.would_match = [...mapped];
    report.missing = un.filter((f) => f.required).map((f) => f.label);
    report.unexpected = un.filter((f) => !f.required && !isBlank(f.label)).map((f) => f.label);
    report.left_blank = un.filter((f) => !f.required && isBlank(f.label)).map((f) => f.label);
    report.plan_stops = p.stops;
    report.captcha = read.captcha;
    report.stray_controls = read.stray;
    report.stray_labels = read.stray_labels;
    report.screenshot = join(out, `${report.pack}-inspect.png`);
    await page.screenshot({ path: report.screenshot, fullPage: true });
    report.untouched = await page.evaluate(() => [...document.querySelectorAll("input, textarea, select")]
      .every((c) => (c.type === "file" ? c.files.length === 0 : c.type === "radio" || c.type === "checkbox" ? !c.checked : !c.value)));
    report.submitted = await page.evaluate(() => document.body.dataset.submitted === "yes");
    await emit(report, 0);
  }
  const stops = [...p.stops];
  if (read.captcha) stops.push("captcha present: hand to you, no solving");
  if (read.stray) stops.push(`${read.stray} unexpected control(s) outside known field entries: ${read.stray_labels.join(" | ")}`);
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
  if (o["test-pause-before-click"]) { // TESTS ONLY (needs --test-fixture): a window to change the world
    writeFileSync(join(out, "paused-before-click"), "");
    const until = Date.now() + Number(o["test-pause-before-click"]);
    while (Date.now() < until && !existsSync(join(home, ".kanithanj/KILL"))) await new Promise((ok) => setTimeout(ok, 100));
  }
  // Re-run the live gate under the lock immediately before the click (kill, rails, ledger, audit, approval).
  const g2 = spawnSync(bin, gargs, { encoding: "utf8" });
  let gate2 = null;
  try { gate2 = JSON.parse(g2.stdout); } catch {}
  if (g2.status !== 0 || !gate2 || !gate2.ok) await emit({ ...report, stops: gate2 ? gate2.stops : [`gate error: ${g2.stderr.trim()}`] }, 2);
  const moved = pageUrlCheck(page.url(), "before the click");
  if (isLocal) moved.push(...postingCheck(await page.getAttribute('meta[name="kk-posting"]', "content").catch(() => null)));
  if (moved.length) await emit({ ...report, stops: moved }, 2);
  lock && (lock.keep = true); // from the click on, the lock stays unless the row is recorded
  const before = page.url();
  await submit.click();
  // Ashby confirmation: success container, a thank-you text, or a success/confirmation URL.
  const confirmed = await page.waitForFunction((u0) =>
    !!document.querySelector(".ashby-application-form-success-container") ||
    /thank you for applying|application (was |has been )?(submitted|received)/i.test(document.body.innerText) ||
    (location.href !== u0 && /success|confirm|thank/i.test(location.href)), before, { timeout: Number(o["confirm-timeout"] || 20000) })
    .then(() => true, () => false);
  report.confirmation = join(out, `${report.pack}-confirmation.png`);
  await page.screenshot({ path: report.confirmation, fullPage: true });
  const t = new Date(), off = -t.getTimezoneOffset(), z = (n) => String(Math.abs(n)).padStart(2, "0");
  const stamp = `${t.getFullYear()}-${z(t.getMonth() + 1)}-${z(t.getDate())}T${z(t.getHours())}:${z(t.getMinutes())}:${z(t.getSeconds())}${off >= 0 ? "+" : "-"}${z(Math.trunc(off / 60))}:${z(off % 60)}`;
  const recArgs = ["record", "--pack", pack, "--ledger", o.ledger, "--manifest", o.manifest, ...(o.key ? ["--key", o.key] : []),
    ...(lock ? ["--lock-token", lock.token] : []),
    "--submit-time", stamp, "--ensembly-bin", process.env.ENSEMBLY_BIN || "ensembly"];
  if (!confirmed) {
    // Clicked but no confirmation seen: do NOT record as submitted; a person checks (email, Ashby) and records by hand.
    report.submitted = "unknown";
    report.record_manually = `${bin} ${recArgs.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(" ")}`;
    report.stops = [`no Ashby confirmation within ${Number(o["confirm-timeout"] || 20000)} ms: check the submission; if it went through, run record_manually, then remove ${o.ledger}.lock`];
    await emit(report, 5);
  }
  report.submitted = true;
  // record verifies signature + approve only, then always appends (no second live gate)
  const rec = spawnSync(bin, recArgs, { encoding: "utf8" });
  report.ledger = rec.status === 0 ? "appended" : `append FAILED (mark unknown, verify by email; submit lock ${o.ledger}.lock kept): ${rec.stderr.trim()}`;
  if (rec.status === 0 && lock) lock.keep = false;
  await emit(report, rec.status === 0 ? 0 : 1);
} finally {
  await browser.close().catch(() => {});
}
