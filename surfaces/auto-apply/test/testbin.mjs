// Tests use a separate build with the TEST-ONLY sign confirmation (cargo feature
// `test-only-confirm`) in its own target dir, so <target>/debug/kanithanj-apply stays a normal build.
// <target> is CARGO_TARGET_DIR when set, else the checkout's target/ (lib/targetdir.mjs).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, copyFileSync, chmodSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { targetDir, applyBin, liveBin } from "../lib/targetdir.mjs";

export const repo = join(dirname(fileURLToPath(import.meta.url)), "../../..");
export function testBin() {
  const dir = join(targetDir(process.env, repo), "test-only-confirm");
  const r = spawnSync("cargo", ["build", "-q", "-p", "kanithanj-autoapply", "--features", "test-only-confirm", "--target-dir", dir],
    { cwd: repo, stdio: "inherit" });
  if (r.status !== 0) throw new Error("cargo build (test-only-confirm) failed");
  return join(dir, "debug/kanithanj-apply");
}

// The normal build at <target>/debug/kanithanj-apply: what ashby.mjs uses in --live, where the
// KANITHANJ_APPLY_BIN override is refused.
export function normalBin() {
  const r = spawnSync("cargo", ["build", "-q", "-p", "kanithanj-autoapply"], { cwd: repo, stdio: "inherit", env: { ...process.env, CARGO_TARGET_DIR: targetDir(process.env, repo) } });
  if (r.status !== 0) throw new Error("cargo build (kanithanj-apply) failed");
  return applyBin(process.env, repo);
}

// --live runs only <checkout>/target/debug/kanithanj-apply, a real file it checks (no symlink,
// inside <checkout>/target, not group/world-writable). The live e2e tests copy the shared build
// there (0755) and cleanupLiveBin removes it again, so no link or target/ folder stays behind.
let createdTarget = false;
export function liveBinReady() {
  const built = normalBin();
  const fixed = liveBin(repo);
  createdTarget = !existsSync(join(repo, "target"));
  mkdirSync(dirname(fixed), { recursive: true });
  rmSync(fixed, { force: true });
  copyFileSync(built, fixed);
  chmodSync(fixed, 0o755);
  return fixed;
}
export function cleanupLiveBin() {
  rmSync(liveBin(repo), { force: true });
  if (createdTarget) rmSync(join(repo, "target"), { recursive: true, force: true });
}
