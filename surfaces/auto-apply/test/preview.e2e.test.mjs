// Preview page audit behaviour in a real browser (fictional companies only), then sign as the real gate.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, cpSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { launch } from "../lib/browser.mjs";
import { testBin } from "./testbin.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "../../..");
let bin;
const at = new Date(Date.now() - 3600e3).toISOString().slice(0, 19) + "+00:00";

test("approve disabled for block/unaudited/stale, flag needs the tick, sign re-checks", async () => {
  bin = testBin();
  const home = mkdtempSync(join(tmpdir(), "kk-prev-"));
  const src = join(repo, "crates/autoapply/fixtures/packs/northwind-product-engineer");
  const cos = { pass: "Northwind Robotics", flag: "Contoso Labs", block: "Fabrikam Works", none: "Tailspin Toys", stale: "Litware Inc" };
  for (const [k, name] of Object.entries(cos)) {
    const d = join(home, "packs", k);
    cpSync(src, d, { recursive: true });
    const md = readFileSync(join(d, "PACK.md"), "utf8").replace("Northwind Robotics", name).replace("northwind-fictional/00000000-0000-4000-8000-000000000001", `${k}-fictional/0000-${k}`);
    writeFileSync(join(d, "PACK.md"), md);
  }
  const row = (company, verdict, when = at) => JSON.stringify({ company, domain: company.split(" ")[0].toLowerCase() + ".example", verdict,
    checks: [{ id: "reviews_news", result: verdict, note: `fixture ${verdict}`, sources: ["https://example.test/evidence"] }], audited_at: when, audited_by: "test" });
  const audits = join(home, "audits.jsonl");
  writeFileSync(audits, [row(cos.pass, "pass"), row(cos.flag, "flag"), row(cos.block, "block"), row(cos.stale, "pass", "2026-01-01T10:00:00+01:00")].join("\n") + "\n");
  const env = { ...process.env, HOME: home, KANITHANJ_AUDITS: audits, KANITHANJ_LIVE_SUBMIT: "" };
  const html = join(home, "p.html");
  const pv = spawnSync(bin, ["preview", "--pack-root", join(home, "packs"), "--out", html], { env, encoding: "utf8" });
  assert.equal(pv.status, 0, pv.stderr);
  assert.match(pv.stdout, /1 approvable, 1 flag, 1 block, 1 unaudited, 1 stale/);

  const dec = join(home, "approvals.json");
  const b = await launch();
  try {
  const p = await (await b.newContext({ acceptDownloads: true })).newPage();
  await p.goto(pathToFileURL(html).href);
  const ap = (k) => p.locator(".card", { hasText: cos[k] }).locator(".ap");
  for (const k of ["block", "none", "stale"]) assert.equal(await ap(k).isDisabled(), true, k + " " + (await p.locator(".card", { hasText: cos[k] }).innerText()).slice(0, 300));
  assert.equal(await ap("pass").isDisabled(), false);
  assert.equal(await ap("flag").isDisabled(), true, "flag before tick");
  await p.locator(".card", { hasText: cos.flag }).getByText("I reviewed the flags").click();
  assert.equal(await ap("flag").isDisabled(), false, "flag after tick");
  await ap("pass").click(); await ap("flag").click();
  const [dl] = await Promise.all([p.waitForEvent("download"), p.locator("#dl").click()]);
  await dl.saveAs(dec);
  } finally { await b.close(); }
  const m = JSON.parse(readFileSync(dec, "utf8"));
  const byId = Object.fromEntries(m.entries.map((e) => [e.pack_id, e]));
  assert.deepEqual([byId.pass.audit_verdict, byId.pass.flags_reviewed], ["pass", false]);
  assert.deepEqual([byId.flag.audit_verdict, byId.flag.flags_reviewed], ["flag", true]);
  assert.ok(byId.flag.audited_at);

  // TEST-ONLY typed confirmation and a temp key (the real sign reads /dev/tty)
  const n = (f) => JSON.parse(readFileSync(f, "utf8")).entries.filter((e) => e.decision === "approve").length;
  const sign = (f) => spawnSync(bin, ["sign", f, "--key", join(home, "test.key"), "--out", join(home, "m.json")],
    { env: { ...env, KANITHANJ_TEST_ONLY_CONFIRM: `I approve ${n(f)}` }, encoding: "utf8" });
  assert.equal(sign(dec).status, 0, sign(dec).stderr);
  // bypass: edit the downloaded file to approve the blocked pack as if it passed
  const blk = JSON.parse(readFileSync(dec, "utf8"));
  const page = readFileSync(html, "utf8");
  const data = JSON.parse(page.match(/id="data">(.*?)<\/script>/s)[1].replace(/\\u003c/g, "<").replace(/\\u003e/g, ">"));
  const c = data.cards.find((x) => x.id === "block");
  blk.entries.push({ pack_id: "block", pack_dir: c.dir, company: c.company, role: c.role, link: c.link, decision: "approve",
    pack_sha256: c.sha256, audit_verdict: "pass", audited_at: at, flags_reviewed: true });
  const bf = join(home, "bypass.json"); writeFileSync(bf, JSON.stringify(blk));
  const r = sign(bf);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /block/);
});
