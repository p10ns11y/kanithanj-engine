// Load the CV for an upload. The in-pack rule is checked on the file that was actually opened:
// open first, then resolve the real path and confirm it is the same inode as the open fd, then
// read the bytes from that fd. A symlink (file or directory) that resolves outside the pack is
// refused, and swapping the path after the check cannot change what gets uploaded.
import { openSync, fstatSync, statSync, realpathSync, readFileSync, closeSync } from "node:fs";
import { basename, sep } from "node:path";

export function loadCv(pack, cv, { inPackOnly }) {
  let fd;
  try {
    fd = openSync(cv, "r");
  } catch {
    return { stop: `CV not found: ${basename(cv)}` };
  }
  try {
    const opened = fstatSync(fd);
    if (!opened.isFile()) return { stop: `CV is not a regular file: ${basename(cv)}` };
    if (inPackOnly) {
      let real, packReal;
      try {
        real = realpathSync(cv);
        packReal = realpathSync(pack);
      } catch {
        return { stop: "live refused: CV path cannot be resolved" };
      }
      const now = statSync(real);
      if (now.dev !== opened.dev || now.ino !== opened.ino) return { stop: "live refused: CV changed while it was checked" };
      if (!real.startsWith(packReal + sep)) return { stop: "live refused: CV path points outside the pack" };
    }
    return { file: { name: basename(cv), mimeType: "application/pdf", buffer: readFileSync(fd) } };
  } finally {
    closeSync(fd);
  }
}
