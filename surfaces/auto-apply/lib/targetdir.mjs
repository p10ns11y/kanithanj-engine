// Cargo build folder: CARGO_TARGET_DIR when set (shared build folder), else <checkout>/target.
// A relative CARGO_TARGET_DIR resolves from the repo root, as cargo does for a workspace.
import { join, resolve } from "node:path";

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
