// End-to-end against a LOCAL fixture served on 127.0.0.1. Never touches a real posting.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync, existsSync, mkdtempSync, cpSync, writeFileSync, mkdirSync, renameSync, rmSync, symlinkSync, chmodSync, lstatSync, linkSync } from "node:fs";
import { spawnSync, spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "../../..");
import { testBin, liveBinReady, cleanupLiveBin } from "./testbin.mjs";
import { liveBinProblem } from "../lib/targetdir.mjs";
let bin;
const form = readFileSync(join(here, "../fixtures/ashby-form.html"), "utf8");
const variants = {
  "/form": form,
  "/form-extra": form.replace("<!--EXTRA-->", '<div class="ashby-application-form-field-entry"><label class="ashby-application-form-question-title" for="q_new">How many years of Rust?<span class="req">*</span></label><input id="q_new" type="text" required></div>'),
  // real Ashby (seen 27 Oct inspect): radio groups + consent live outside field entries and outside <form>
  "/form-outside": form.replace("</form>", "</form>").replace("<!--EXTRA-->", "").replace("</body>", '<div class="ashby-section"><p class="q">Do you need a visa sponsorship?*</p><label><input type="radio" name="v" value="a"> Yes</label><label><input type="radio" name="v" value="b"> No</label><p>Keep my data for 2 years?</p><label><input type="checkbox" name="agree"> I agree</label></div></body>'),
  "/form-captcha": form.replace("<!--EXTRA-->", '<div class="g-recaptcha" data-sitekey="fixture"></div>'),
  // submit does nothing visible: no confirmation (review #14)
  "/form-silent": form.replace(/\/\*CONFIRM\*\/.*?\/\*END\*\//, ""),
  // same form, but it is another posting (another company's board)
  "/form-other": form.replace("jobs.ashbyhq.com/northwind-fictional/", "jobs.ashbyhq.com/other-fictional/"),
  // the page changes its own URL once someone types (re-review N3: pre-click URL check)
  "/form-moves": form.replace("</body>", '<script>document.addEventListener("input", () => history.replaceState(null, "", "/somewhere-else"), { once: true });</script></body>'),
};
let server, base;

before(async () => {
  bin = testBin();
  liveBinReady();
  server = createServer((req, res) => {
    if (req.url === "/redirect") { res.writeHead(302, { location: "/form" }); return res.end(); }
    const body = variants[req.url];
    res.writeHead(body ? 200 : 404, { "content-type": "text/html" });
    res.end(body || "nope");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); cleanupLiveBin(); });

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
// --live never takes the KANITHANJ_APPLY_BIN override: it runs target/debug/kanithanj-apply.
function runEnv(home, extra, env) {
  const e = { ...process.env, HOME: home, KANITHANJ_APPLY_BIN: bin, KANITHANJ_LIVE_SUBMIT: "", ...env };
  if (extra.includes("--live") && !("KANITHANJ_APPLY_BIN" in env)) delete e.KANITHANJ_APPLY_BIN;
  if (extra.includes("--live") && !("CARGO_TARGET_DIR" in env)) delete e.CARGO_TARGET_DIR;
  return e;
}
async function run({ home, pack, out, audits }, path, extra = [], env = {}) {
  const c = spawn("node", [join(here, "../ashby.mjs"), "--pack", pack, "--url", base + path, "--out", out, "--audits", audits, "--test-fixture", ...extra], {
    env: runEnv(home, extra, env),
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

test("form URL must be the pack's (approved) posting; local pages only with --test-fixture", async () => {
  // review #2: another company's Ashby form is refused before any browser starts
  const r = await run(setup(), "/form", ["--url", "https://jobs.ashbyhq.com/other-fictional/00000000-0000-4000-8000-000000000009/application"]);
  assert.equal(r.code, 2, r.stderr + r.stdout);
  assert.match(r.report.stops.join(), /not the pack's posting/);
  assert.equal(r.report.screenshot, null);
  const o = await run(setup(), "/form-other");
  assert.equal(o.code, 2, o.stderr + o.stdout);
  assert.match(o.report.stops.join(), /not the pack's posting/);
  assert.equal(o.report.filled.length, 0, "nothing typed");
  const s = setup();
  const c = spawn("node", [join(here, "../ashby.mjs"), "--pack", s.pack, "--url", base + "/form", "--out", s.out, "--audits", s.audits],
    { env: { ...process.env, HOME: s.home, KANITHANJ_APPLY_BIN: bin } });
  let err = ""; c.stderr.on("data", (d) => (err += d));
  assert.equal(await new Promise((ok) => c.on("close", ok)), 1);
  assert.match(err, /--test-fixture/);
});

test("live refuses --cv and answers from outside the pack", async () => {
  // review #4: only files inside the approved (hashed) pack may be submitted live
  const env = { KANITHANJ_LIVE_SUBMIT: "1" };
  const s = setup();
  const r = await run(s, "/form", ["--live", "--cv", join(s.pack, "Sample-CV.pdf")], env);
  assert.equal(r.code, 2, r.stderr + r.stdout);
  assert.match(r.report.stops.join(), /--cv/);
  const t = setup();
  const dst = join(t.home, ".kanithanj/answers/northwind-product-engineer");
  mkdirSync(dst, { recursive: true });
  writeFileSync(join(dst, "answers.local.json"), readFileSync(join(t.pack, "answers.json")));
  spawnSync("rm", [join(t.pack, "answers.json")]);
  const r2 = await run(t, "/form", ["--live"], env);
  assert.equal(r2.code, 2, r2.stderr + r2.stdout);
  assert.match(r2.report.stops.join(), /outside the pack/);
});

// Full live path on the LOCAL fixture with a temp key and TEST-ONLY confirmation: sign -> two
// concurrent live runs -> exactly one submit and one ledger row (review #5, #6 and gap 30).
function liveSetup() {
  const s = setup();
  const md = join(s.pack, "PACK.md");
  writeFileSync(md, readFileSync(md, "utf8").replace("Location:", "Domain: northwind.example\nLocation:"));
  writeFileSync(s.audits, JSON.stringify({ company: "Northwind Robotics", domain: "northwind.example",
    apply_url: "https://jobs.ashbyhq.com/northwind-fictional/00000000-0000-4000-8000-000000000001/application", verdict: "pass",
    checks: [], audited_at: new Date(Date.now() - 3600e3).toISOString().slice(0, 19) + "+00:00", audited_by: "test" }) + "\n");
  const ledger = join(s.home, "ledger.jsonl"); writeFileSync(ledger, "");
  const stub = join(s.home, "ensembly-stub");
  // fictional stand-in for `ensembly apps --ledger L append ...`: appends one submitted row
  writeFileSync(stub, `#!/bin/sh\nL="$3"; shift 4\nprintf '{"company":"Northwind Robotics","role":"Product Engineer","link":"https://jobs.ashbyhq.com/northwind-fictional/00000000-0000-4000-8000-000000000001","status":"submitted","submit_time":"%s","cv_version":"v1"}\\n' "$(date -Iseconds)" >> "$L"\necho appended\n`, { mode: 0o755 });
  const pk = JSON.parse(spawnSync(bin, ["gate", "--pack", s.pack, "--audits", s.audits], { encoding: "utf8", env: { ...process.env, HOME: s.home } }).stdout);
  const sha = spawnSync(bin, ["preview", "--pack-root", join(s.home, "packs"), "--audits", s.audits, "--out", join(s.home, "p.html")], { encoding: "utf8", env: { ...process.env, HOME: s.home } });
  assert.equal(sha.status, 0, sha.stderr);
  const page = readFileSync(join(s.home, "p.html"), "utf8");
  const card = JSON.parse(page.match(/id="data">(.*?)<\/script>/s)[1].replace(/\\u003c/g, "<").replace(/\\u003e/g, ">")).cards[0];
  const dec = join(s.home, "approvals.json");
  writeFileSync(dec, JSON.stringify({ version: 1, created_at: "2026-10-27T08:00:00+01:00", signature: null, entries: [{ pack_id: card.id,
    pack_dir: card.dir, company: card.company, role: card.role, link: pk.link, decision: "approve", pack_sha256: card.sha256,
    audit_verdict: card.audit.verdict, audited_at: card.audit.audited_at, flags_reviewed: false }] }));
  const key = join(s.home, "test.key"), man = join(s.home, "m.json");
  const sg = spawnSync(bin, ["sign", dec, "--key", key, "--audits", s.audits, "--out", man],
    { encoding: "utf8", env: { ...process.env, HOME: s.home, KANITHANJ_TEST_ONLY_CONFIRM: "I approve 1" } });
  assert.equal(sg.status, 0, sg.stderr);
  return { ...s, ledger, stub, key, man };
}

test("two concurrent live runs on the fixture: exactly one submits and records", async () => {
  const s = liveSetup();
  const live = ["--live", "--ledger", s.ledger, "--manifest", s.man, "--key", s.key];
  const env = { KANITHANJ_LIVE_SUBMIT: "1", ENSEMBLY_BIN: s.stub };
  const [a, b] = await Promise.all([run(s, "/form", live, env), run(s, "/form", live, env)]);
  const rs = [a, b];
  assert.equal(rs.filter((r) => r.report && r.report.submitted === true).length, 1, JSON.stringify(rs.map((r) => r.report || r.stderr)));
  const other = rs.find((r) => !(r.report && r.report.submitted));
  assert.equal(other.code, 2, other.stderr + other.stdout);
  assert.match(other.report.stops.join(), /locked|duplicate/);
  assert.equal(readFileSync(s.ledger, "utf8").trim().split("\n").length, 1, "one ledger row");
  assert.ok(!existsSync(s.ledger + ".lock"), "lock released after record");
  // and a third run afterwards is a duplicate
  const c = await run(s, "/form", live, env);
  assert.equal(c.code, 2);
  assert.match(c.report.stops.join(), /duplicate/);
});

test("dry-run refuses a real form when the live gate would refuse the pack", async () => {
  // review #12: no signed approval (and no Domain: line) -> no filling of the real page
  const r = await run(setup(), "/form", ["--url", "https://jobs.ashbyhq.com/northwind-fictional/00000000-0000-4000-8000-000000000001/application"]);
  assert.equal(r.code, 2, r.stderr + r.stdout);
  assert.match(r.report.stops.join(), /live gate would refuse/);
  assert.equal(r.report.screenshot, null, "browser never started");
});

test("live re-runs the gate under the lock right before the click", async () => {
  // review #13: a kill file that appears during the fill stops the submit
  const s = liveSetup();
  const live = ["--live", "--ledger", s.ledger, "--manifest", s.man, "--key", s.key, "--test-pause-before-click", "20000"];
  const p = run(s, "/form", live, { KANITHANJ_LIVE_SUBMIT: "1", ENSEMBLY_BIN: s.stub });
  const marker = join(s.out, "paused-before-click");
  for (let i = 0; i < 300 && !existsSync(marker); i++) await new Promise((ok) => setTimeout(ok, 100));
  assert.ok(existsSync(marker), "filler reached the click");
  mkdirSync(join(s.home, ".kanithanj"), { recursive: true });
  writeFileSync(join(s.home, ".kanithanj/KILL"), "");
  const r = await p;
  assert.equal(r.code, 2, r.stderr + r.stdout);
  assert.match(r.report.stops.join(), /kill/);
  assert.equal(r.report.submitted, false);
  assert.equal(readFileSync(s.ledger, "utf8"), "", "no ledger row");
  assert.ok(!existsSync(s.ledger + ".lock"), "lock released");
});

test("no Ashby confirmation after the click: unknown, no ledger row, non-zero, manual record command", async () => {
  // review #14
  const s = liveSetup();
  const live = ["--live", "--ledger", s.ledger, "--manifest", s.man, "--key", s.key, "--confirm-timeout", "1500"];
  const r = await run(s, "/form-silent", live, { KANITHANJ_LIVE_SUBMIT: "1", ENSEMBLY_BIN: s.stub });
  assert.equal(r.code, 5, r.stderr + r.stdout);
  assert.equal(r.report.submitted, "unknown");
  assert.equal(readFileSync(s.ledger, "utf8"), "", "nothing recorded as submitted");
  assert.match(r.report.record_manually, /kanithanj-apply record --pack .* --submit-time/);
  assert.ok(existsSync(s.ledger + ".lock"), "lock kept for a person to check");
});

// re-review N3: the page URL is checked after load (redirects) and again just before the click
test("live refuses a form reached through a redirect", async () => {
  const s = liveSetup();
  const live = ["--live", "--ledger", s.ledger, "--manifest", s.man, "--key", s.key];
  const r = await run(s, "/redirect", live, { KANITHANJ_LIVE_SUBMIT: "1", ENSEMBLY_BIN: s.stub });
  assert.equal(r.code, 2, r.stderr + r.stdout);
  assert.match(r.report.stops.join(), /page URL/);
  assert.equal(r.report.submitted, false);
  assert.equal(readFileSync(s.ledger, "utf8"), "", "no ledger row");
  assert.ok(!existsSync(s.ledger + ".lock"), "lock released");
});

test("live refuses when the page URL changed before the click", async () => {
  const s = liveSetup();
  const live = ["--live", "--ledger", s.ledger, "--manifest", s.man, "--key", s.key];
  const r = await run(s, "/form-moves", live, { KANITHANJ_LIVE_SUBMIT: "1", ENSEMBLY_BIN: s.stub });
  assert.equal(r.code, 2, r.stderr + r.stdout);
  assert.match(r.report.stops.join(), /page URL/);
  assert.equal(r.report.submitted, false);
  assert.equal(readFileSync(s.ledger, "utf8"), "", "no ledger row");
});

// re-review N5: every exit after the lock is taken frees it (die() included)
test("a gate error after the lock is taken still releases the lock", async () => {
  const s = liveSetup();
  // real binary: an unreadable manifest makes `gate` exit 1 with no JSON, after the lock is taken
  writeFileSync(s.man, "not-json");
  const live = ["--live", "--ledger", s.ledger, "--manifest", s.man, "--key", s.key];
  const r = await run(s, "/form", live, { KANITHANJ_LIVE_SUBMIT: "1", ENSEMBLY_BIN: s.stub });
  assert.equal(r.code, 1, r.stderr + r.stdout);
  assert.match(r.stderr, /gate error/);
  assert.ok(!existsSync(s.ledger + ".lock"), "lock released on die()");
});

// re-review N7: --inspect treats an unreadable kill-file path as killed
test("--inspect fails closed when the kill file cannot be checked", async () => {
  const s = setup();
  writeFileSync(join(s.home, ".kanithanj"), "not a directory"); // stat .kanithanj/KILL -> ENOTDIR
  const r = await run(s, "/form", ["--inspect"]);
  assert.equal(r.code, 2, r.stderr + r.stdout);
  assert.match(r.report.stops.join(), /kill/);
});

// review #20 R1: a stub binary could skip signed approval, rails and company audit
test("live refuses the KANITHANJ_APPLY_BIN override before any gate call", async () => {
  const s = liveSetup();
  const stub = join(s.home, "apply-stub");
  writeFileSync(stub, `#!/bin/sh\necho '{"ok":true,"stops":[]}'\n`, { mode: 0o755 });
  const live = ["--live", "--ledger", s.ledger, "--manifest", s.man, "--key", s.key];
  const r = await run(s, "/form", live, { KANITHANJ_LIVE_SUBMIT: "1", ENSEMBLY_BIN: s.stub, KANITHANJ_APPLY_BIN: stub });
  assert.notEqual(r.code, 0, r.stderr + r.stdout);
  assert.match(r.stderr + r.stdout, /KANITHANJ_APPLY_BIN/);
  assert.equal(readFileSync(s.ledger, "utf8"), "", "no ledger row");
});

// review #23 R4: CARGO_TARGET_DIR must not pick the binary in --live (a second route to a stub)
test("live refuses CARGO_TARGET_DIR and never runs a binary from it", async () => {
  const s = liveSetup();
  const x = join(s.home, "fake-target");
  mkdirSync(join(x, "debug"), { recursive: true });
  const ran = join(s.home, "stub-ran");
  writeFileSync(join(x, "debug/kanithanj-apply"), `#!/bin/sh\ntouch "${ran}"\necho '{"ok":true,"stops":[]}'\n`, { mode: 0o755 });
  const live = ["--live", "--ledger", s.ledger, "--manifest", s.man, "--key", s.key];
  const r = await run(s, "/form", live, { KANITHANJ_LIVE_SUBMIT: "1", ENSEMBLY_BIN: s.stub, CARGO_TARGET_DIR: x });
  assert.notEqual(r.code, 0, r.stderr + r.stdout);
  assert.match(r.stderr + r.stdout, /CARGO_TARGET_DIR/);
  assert.ok(!existsSync(ran), "stub from CARGO_TARGET_DIR ran");
  assert.equal(readFileSync(s.ledger, "utf8"), "", "no ledger row");
  assert.ok(!existsSync(s.ledger + ".lock"), "no lock taken");
});

// review #23 R5: the fixed live binary must be a real, non-writable-by-others file inside <checkout>/target
const fixedBin = join(repo, "target/debug/kanithanj-apply");
async function withFixedBin(swap, fn) {
  const keep = fixedBin + ".keep";
  renameSync(fixedBin, keep);
  try { swap(); return await fn(); } finally { rmSync(fixedBin, { force: true }); renameSync(keep, fixedBin); }
}
const liveArgs = (s) => ["--live", "--ledger", s.ledger, "--manifest", s.man, "--key", s.key];

test("live refuses a symlinked binary and never runs what it points to", async () => {
  const s = liveSetup();
  const ran = join(s.home, "stub-ran"), stub = join(s.home, "stub");
  writeFileSync(stub, `#!/bin/sh\ntouch "${ran}"\necho '{"ok":true,"stops":[]}'\n`, { mode: 0o755 });
  const r = await withFixedBin(() => symlinkSync(stub, fixedBin), () => run(s, "/form", liveArgs(s), { KANITHANJ_LIVE_SUBMIT: "1", ENSEMBLY_BIN: s.stub }));
  assert.notEqual(r.code, 0, r.stderr + r.stdout);
  assert.match(r.stderr + r.stdout, /symlink/);
  assert.ok(!existsSync(ran), "stub behind the link ran");
  assert.equal(readFileSync(s.ledger, "utf8"), "", "no ledger row");
  assert.ok(!existsSync(s.ledger + ".lock"), "no lock taken");
});

test("live refuses a group- or world-writable binary", async () => {
  const s = liveSetup();
  const r = await withFixedBin(() => { cpSync(fixedBin + ".keep", fixedBin); chmodSync(fixedBin, 0o775); },
    () => run(s, "/form", liveArgs(s), { KANITHANJ_LIVE_SUBMIT: "1", ENSEMBLY_BIN: s.stub }));
  assert.notEqual(r.code, 0, r.stderr + r.stdout);
  assert.match(r.stderr + r.stdout, /writable/);
  assert.equal(readFileSync(s.ledger, "utf8"), "", "no ledger row");
  assert.ok(!existsSync(s.ledger + ".lock"), "no lock taken");
});

test("live runs a real 0755 binary inside <checkout>/target", async () => {
  const st = lstatSync(fixedBin);
  assert.ok(st.isFile() && !st.isSymbolicLink(), "fixed binary is a real file");
  assert.equal(st.mode & 0o777, 0o755);
  const s = liveSetup();
  const r = await run(s, "/form", liveArgs(s), { KANITHANJ_LIVE_SUBMIT: "1", ENSEMBLY_BIN: s.stub });
  assert.equal(r.code, 0, r.stderr + r.stdout);
  assert.equal(r.report.submitted, true);
});

// review #23 R6: a symlinked <checkout>/target must not move the allowed root
test("live refuses a symlinked target folder and never runs the stub behind it", async () => {
  const s = liveSetup();
  const tgt = join(repo, "target"), keep = tgt + ".keep-r6";
  const elsewhere = join(s.home, "elsewhere"), ran = join(s.home, "stub-ran");
  mkdirSync(join(elsewhere, "debug"), { recursive: true });
  writeFileSync(join(elsewhere, "debug/kanithanj-apply"), `#!/bin/sh\ntouch "${ran}"\necho '{"ok":true,"stops":[]}'\n`, { mode: 0o755 });
  renameSync(tgt, keep);
  let r;
  try {
    symlinkSync(elsewhere, tgt);
    r = await run(s, "/form", liveArgs(s), { KANITHANJ_LIVE_SUBMIT: "1", ENSEMBLY_BIN: s.stub });
  } finally { rmSync(tgt, { force: true }); renameSync(keep, tgt); }
  assert.notEqual(r.code, 0, r.stderr + r.stdout);
  assert.match(r.stderr + r.stdout, /live refused: .*symlink/);
  assert.ok(!existsSync(ran), "stub behind the symlinked target ran");
  assert.equal(readFileSync(s.ledger, "utf8"), "", "no ledger row");
  assert.ok(!existsSync(s.ledger + ".lock"), "no lock taken");
});

// R7: cargo's own layout: target/debug/kanithanj-apply is a hard link of target/debug/deps/kanithanj_apply-<hash>
test("live accepts cargo's hard-linked layout (deps file + debug link)", async () => {
  const s = liveSetup();
  const dep = join(repo, "target/debug/deps/kanithanj_apply-abc123");
  mkdirSync(dirname(dep), { recursive: true });
  let r, problem;
  try {
    r = await withFixedBin(() => { cpSync(fixedBin + ".keep", dep); chmodSync(dep, 0o755); linkSync(dep, fixedBin); },
      () => { problem = liveBinProblem(repo); return run(s, "/form", liveArgs(s), { KANITHANJ_LIVE_SUBMIT: "1", ENSEMBLY_BIN: s.stub }); });
  } finally { rmSync(dep, { force: true }); }
  assert.equal(problem, null);
  assert.equal(r.code, 0, r.stderr + r.stdout);
  assert.equal(r.report.submitted, true);
});

// O9: no setuid/setgid binary
test("live refuses a setuid or setgid binary", async () => {
  const s = liveSetup();
  const r = await withFixedBin(() => { cpSync(fixedBin + ".keep", fixedBin); chmodSync(fixedBin, 0o4755); },
    () => run(s, "/form", liveArgs(s), { KANITHANJ_LIVE_SUBMIT: "1", ENSEMBLY_BIN: s.stub }));
  assert.notEqual(r.code, 0, r.stderr + r.stdout);
  assert.match(r.stderr + r.stdout, /setuid/);
  assert.equal(readFileSync(s.ledger, "utf8"), "", "no ledger row");
});
