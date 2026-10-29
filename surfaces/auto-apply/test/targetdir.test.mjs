// Shared build folder rule: with CARGO_TARGET_DIR set, the helpers build and locate the
// binary there and never create <checkout>/target.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { targetDir, applyBin } from "../lib/targetdir.mjs";
import { repo, normalBin } from "./testbin.mjs";

test("targetDir uses CARGO_TARGET_DIR when set, checkout target/ only when unset", () => {
  assert.equal(targetDir({ CARGO_TARGET_DIR: "/x/shared" }, "/r"), "/x/shared");
  assert.equal(targetDir({}, "/r"), join("/r", "target"));
  assert.equal(applyBin({ CARGO_TARGET_DIR: "/x/shared" }, "/r"), "/x/shared/debug/kanithanj-apply");
});

test("a relative CARGO_TARGET_DIR resolves from the repo root (the folder the tests run cargo from)", () => {
  assert.equal(targetDir({ CARGO_TARGET_DIR: "rel/t" }, "/r"), "/r/rel/t");
  assert.equal(applyBin({ CARGO_TARGET_DIR: "../shared" }, "/w/r"), "/w/shared/debug/kanithanj-apply");
});

test("normalBin builds into CARGO_TARGET_DIR and leaves no <checkout>/target", () => {
  const had = existsSync(join(repo, "target"));
  const tmp = mkdtempSync(join(tmpdir(), "kj-target-"));
  const prev = process.env.CARGO_TARGET_DIR;
  process.env.CARGO_TARGET_DIR = tmp;
  try {
    const bin = normalBin();
    assert.equal(bin, join(tmp, "debug/kanithanj-apply"));
    assert.ok(existsSync(bin));
    if (!had) assert.ok(!existsSync(join(repo, "target")), "checkout target/ was created");
  } finally {
    if (prev === undefined) delete process.env.CARGO_TARGET_DIR; else process.env.CARGO_TARGET_DIR = prev;
    rmSync(tmp, { recursive: true, force: true });
  }
});
