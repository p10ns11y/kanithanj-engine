// Cargo build folder: CARGO_TARGET_DIR when set (shared build folder), else <checkout>/target.
// A relative CARGO_TARGET_DIR resolves from the repo root, the folder the tests run cargo from.
import { join, resolve, sep } from "node:path";
import { lstatSync, realpathSync } from "node:fs";

export function targetDir(env, repo) {
  return env.CARGO_TARGET_DIR ? resolve(repo, env.CARGO_TARGET_DIR) : join(repo, "target");
}

export function applyBin(env, repo) {
  return join(targetDir(env, repo), "debug/kanithanj-apply");
}

// --live: one fixed path, never taken from the environment.
export function liveBin(repo) {
  return join(repo, "target/debug/kanithanj-apply");
}

// --live: why the fixed binary must not run (null = ok). It must be a real file (no symlink),
// its real path inside <checkout>/target, and not group- or world-writable.
export function liveBinProblem(repo) {
  const p = liveBin(repo);
  let st;
  try { st = lstatSync(p); } catch { return `${p} not found: build it with cargo build -p kanithanj-autoapply (no CARGO_TARGET_DIR)`; }
  if (st.isSymbolicLink()) return `${p} is a symlink`;
  if (!st.isFile()) return `${p} is not a regular file`;
  let real, root;
  try { real = realpathSync(p); root = realpathSync(join(repo, "target")); } catch { return `${p} cannot be resolved`; }
  if (!real.startsWith(root + sep)) return `${p} resolves outside <checkout>/target`;
  if (st.mode & 0o022) return `${p} is group- or world-writable`;
  return null;
}
