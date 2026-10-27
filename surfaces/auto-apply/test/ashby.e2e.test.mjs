// End-to-end against a LOCAL fixture served on 127.0.0.1. Never touches a real posting.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync, existsSync, mkdtempSync, cpSync, writeFileSync, mkdirSync } from "node:fs";
import { spawnSync, spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "../../..");
const bin = join(repo, "target/debug/kanithanj-apply");
const form = readFileSync(join(here, "../fixtures/ashby-form.html"), "utf8");
const variants = {
  "/form": form,
  "/form-extra": form.replace("<!--EXTRA-->", '<div class="ashby-application-form-field-entry"><label class="ashby-application-form-question-title" for="q_new">How many years of Rust?<span class="req">*</span></label><input id="q_new" type="text" required></div>'),
  // real Ashby (seen 27 Oct inspect): radio groups + consent live outside field entries and outside <form>
  "/form-outside": form.replace("</form>", "</form>").replace("<!--EXTRA-->", "").replace("</body>", '<div class="ashby-section"><p class="q">Do you need a visa sponsorship?*</p><label><input type="radio" name="v" value="a"> Yes</label><label><input type="radio" name="v" value="b"> No</label><p>Keep my data for 2 years?</p><label><input type="checkbox" name="agree"> I agree</label></div></body>'),
  "/form-captcha": form.replace("<!--EXTRA-->", '<div class="g-recaptcha" data-sitekey="fixture"></div>'),
};
let server, base;

before(async () => {
  spawnSync("cargo", ["build", "-q", "-p", "kanithanj-autoapply"], { cwd: repo, stdio: "inherit" });
  server = createServer((req, res) => {
    const body = variants[req.url];
    res.writeHead(body ? 200 : 404, { "content-type": "text/html" });
    res.end(body || "nope");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

function writeAudit(f, verdict, at = new Date(Date.now() - 3600e3).toISOString().slice(0, 19) + "+00:00") {
  writeFileSync(f, JSON.stringify({ company: "Northwind Robotics", domain: "northwind.example", verdict,
    checks: [{ id: "reviews_news", result: verdict, note: "fixture", sources: ["https://example.test/e"] }], audited_at: at, audited_by: "test" }) + "\n");
}
function setup() {
  const home = mkdtempSync(join(tmpdir(), "kk-home-"));
  const pack = join(home, "packs/northwind-product-engineer");
  cpSync(join(repo, "crates/autoapply/fixtures/packs/northwind-product-engineer"), pack, { recursive: true });
  const audits = join(home, "audits.jsonl");
  writeAudit(audits, "pass");
  return { home, pack, out: join(home, "out"), audits };
}
// async spawn: the fixture server lives in this process, so the event loop must keep running
async function run({ home, pack, out, audits }, path, extra = [], env = {}) {
  const c = spawn("node", [join(here, "../ashby.mjs"), "--pack", pack, "--url", base + path, "--out", out, "--audits", audits, ...extra], {
    env: { ...process.env, HOME: home, KANITHANJ_APPLY_BIN: bin, KANITHANJ_LIVE_SUBMIT: "", ...env },
  });
  const r = { stdout: "", stderr: "" };
  c.stdout.on("data", (d) => (r.stdout += d));
  c.stderr.on("data", (d) => (r.stderr += d));
  r.status = await new Promise((ok) => c.on("close", ok));
  let report = null;
  try { report = JSON.parse(r.stdout.trim().split("\n").pop()); } catch {}
  return { code: r.status, report, stdout: r.stdout, stderr: r.stderr };
}

test("dry-run (default) fills every field, screenshots, never submits", async () => {
  const s = setup();
  const r = await run(s, "/form");
  assert.equal(r.code, 0, r.stderr + r.stdout);
  assert.equal(r.report.mode, "dry-run");
  assert.equal(r.report.submitted, false);
  assert.equal(r.report.filled.length, 8);
  assert.ok(existsSync(r.report.screenshot), "screenshot");
  assert.ok(!r.stdout.includes("alex.sample@example.test"), "values must not be logged");
  assert.equal(r.report.audit_store, s.audits, "report names the audit store the gate used");
});

test("new required question stops and names it", async () => {
  const r = await run(setup(), "/form-extra");
  assert.equal(r.code, 3, r.stderr + r.stdout);
  assert.match(r.report.stops.join(), /How many years of Rust\?/);
  assert.equal(r.report.submitted, false);
});

test("captcha stops", async () => {
  const r = await run(setup(), "/form-captcha");
  assert.equal(r.code, 3);
  assert.match(r.report.stops.join(), /captcha/i);
});

test("kill switch stops before the page is opened", async () => {
  const s = setup();
  mkdirSync(join(s.home, ".kanithanj"), { recursive: true });
  writeFileSync(join(s.home, ".kanithanj/KILL"), "");
  const r = await run(s, "/form");
  assert.equal(r.code, 2);
  assert.match(r.report.stops.join(), /kill/);
});

test("ledger duplicate stops", async () => {
  const s = setup();
  const l = join(s.home, "ledger.jsonl");
  writeFileSync(l, JSON.stringify({ company: "Northwind Robotics", role: "Product Engineer", link: "https://jobs.ashbyhq.com/northwind-fictional/00000000-0000-4000-8000-000000000001", status: "submitted", submit_time: "2026-10-26T19:00:00+01:00", cv_version: "v1" }) + "\n");
  const r = await run(s, "/form", ["--ledger", l]);
  assert.equal(r.code, 2);
  assert.match(r.report.stops.join(), /duplicate/);
});

test("--live without env flag + manifest is refused before opening the page", async () => {
  const r = await run(setup(), "/form", ["--live"], { KANITHANJ_LIVE_SUBMIT: "1" });
  assert.equal(r.code, 2);
  assert.match(r.report.stops.join(), /manifest|ledger/);
  const r2 = await run(setup(), "/form", ["--live"]);
  assert.equal(r2.code, 2);
  assert.match(r2.report.stops.join(), /KANITHANJ_LIVE_SUBMIT/);
});

test("non-Ashby, non-local host is refused", async () => {
  const r = await run(setup(), "/form", ["--url", "https://example.com/apply"]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /host/);
});

test("--inspect enumerates and compares without touching any input", async () => {
  const s = setup();
  const r = await run(s, "/form-extra", ["--inspect"]);
  assert.equal(r.code, 0, r.stderr + r.stdout);
  assert.equal(r.report.mode, "inspect");
  assert.equal(r.report.fields.length, 10);
  assert.ok(r.report.fields.every((f) => "label" in f && "kind" in f && "required" in f));
  assert.ok(r.report.would_match.includes("Name"));
  assert.deepEqual(r.report.missing, ["How many years of Rust?"]);
  assert.equal(r.report.untouched, true, "inputs must stay empty");
  assert.equal(r.report.submitted, false);
  assert.ok(existsSync(r.report.screenshot));
  assert.equal(r.report.filled, undefined);
});

test("--inspect reports captcha and unexpected optional fields", async () => {
  const r = await run(setup(), "/form-captcha", ["--inspect"]);
  assert.equal(r.code, 0);
  assert.equal(r.report.captcha, true);
});

test("--inspect logs a selector failure with the URL when no Ashby form renders", async () => {
  const r = await run(setup(), "/nope", ["--inspect", "--timeout", "1500"]);
  assert.equal(r.code, 4, r.stderr + r.stdout);
  assert.match(r.report.selector_failures[0], /ashby-application-form-field-entry/);
  assert.ok(r.report.url.endsWith("/nope"));
  assert.ok(existsSync(r.report.screenshot));
});

test("answers found in ~/.kanithanj/answers/<pack>/answers.local.json when pack has none", async () => {
  const s = setup();
  const src = join(s.pack, "answers.json");
  const dst = join(s.home, ".kanithanj/answers/northwind-product-engineer");
  mkdirSync(dst, { recursive: true });
  writeFileSync(join(dst, "answers.local.json"), readFileSync(src));
  spawnSync("rm", [src]);
  const r = await run(s, "/form", ["--inspect"]);
  assert.equal(r.code, 0, r.stderr + r.stdout);
  assert.match(r.report.answers_file, /\.kanithanj\/answers\/northwind-product-engineer\/answers\.local\.json$/);
  assert.deepEqual(r.report.missing, []);
});

test("controls outside field entries / outside <form> are reported and stop the fill", async () => {
  const s = setup();
  const i = await run(s, "/form-outside", ["--inspect"]);
  assert.equal(i.code, 0);
  assert.equal(i.report.stray_controls, 3);
  assert.ok(i.report.stray_labels.some((l) => /visa sponsorship/i.test(l)), JSON.stringify(i.report.stray_labels));
  const d = await run(setup(), "/form-outside");
  assert.equal(d.code, 3, d.stdout);
  assert.match(d.report.stops.join(), /outside known field entries/);
});

test("filler refuses to start unless the company audit is pass (or reviewed flag)", async () => {
  for (const [v, re] of [["block", /company audit is block/], ["flag", /reviewed the flags/]]) {
    const s = setup();
    writeAudit(s.audits, v);
    const r = await run(s, "/form");
    assert.equal(r.code, 2, v + r.stdout);
    assert.match(r.report.stops.join(), re);
    assert.equal(r.report.screenshot, null, "page never opened");
  }
  const st = setup();
  writeAudit(st.audits, "pass", "2026-01-01T10:00:00+01:00");
  assert.match((await run(st, "/form")).report.stops.join(), /stale/);
  const un = setup();
  writeFileSync(un.audits, "");
  assert.match((await run(un, "/form")).report.stops.join(), /unaudited/);
  const gone = setup();
  spawnSync("rm", [gone.audits]);
  const r = await run(gone, "/form");
  assert.equal(r.code, 2);
  assert.match(r.report.stops.join(), /audit store.*missing/);
});
