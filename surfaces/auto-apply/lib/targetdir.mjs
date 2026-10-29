// Cargo build folder: CARGO_TARGET_DIR when set (shared build folder), else <checkout>/target.
import { join } from "node:path";

export function targetDir(env, repo) {
  return env.CARGO_TARGET_DIR || join(repo, "target");
}

export function applyBin(env, repo) {
  return join(targetDir(env, repo), "debug/kanithanj-apply");
}
