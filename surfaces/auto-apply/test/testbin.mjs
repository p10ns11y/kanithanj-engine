// Tests use a separate build with the TEST-ONLY sign confirmation (cargo feature
// `test-only-confirm`) in its own target dir, so target/debug/kanithanj-apply stays a normal build.
import { spawnSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export const repo = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const dir = join(repo, "target/test-only-confirm");
export function testBin() {
  const r = spawnSync("cargo", ["build", "-q", "-p", "kanithanj-autoapply", "--features", "test-only-confirm", "--target-dir", dir],
    { cwd: repo, stdio: "inherit" });
  if (r.status !== 0) throw new Error("cargo build (test-only-confirm) failed");
  return join(dir, "debug/kanithanj-apply");
}

// The normal build at target/debug/kanithanj-apply: what ashby.mjs uses in --live, where the
// KANITHANJ_APPLY_BIN override is refused.
export function normalBin() {
  const r = spawnSync("cargo", ["build", "-q", "-p", "kanithanj-autoapply"], { cwd: repo, stdio: "inherit", env: { ...process.env, CARGO_TARGET_DIR: join(repo, "target") } });
  if (r.status !== 0) throw new Error("cargo build (kanithanj-apply) failed");
  return join(repo, "target/debug/kanithanj-apply");
}
