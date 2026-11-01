// CV file loading: the in-pack rule must hold for the file actually read, not the path text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadCv } from "../lib/cvfile.mjs";

function tree() {
  const root = mkdtempSync(join(tmpdir(), "kk-cv-"));
  const pack = join(root, "packs/p");
  mkdirSync(pack, { recursive: true });
  writeFileSync(join(pack, "Sample-CV.pdf"), "%PDF-in-pack");
  writeFileSync(join(root, "outside.pdf"), "%PDF-outside");
  return { root, pack };
}

test("in-pack CV is read from the opened file", () => {
  const { pack } = tree();
  const r = loadCv(pack, join(pack, "Sample-CV.pdf"), { inPackOnly: true });
  assert.equal(r.stop, undefined);
  assert.equal(r.file.buffer.toString(), "%PDF-in-pack");
  assert.equal(r.file.name, "Sample-CV.pdf");
});

test("symlink inside the pack that resolves outside it is refused in live", () => {
  const { root, pack } = tree();
  symlinkSync(join(root, "outside.pdf"), join(pack, "Linked-CV.pdf"));
  const r = loadCv(pack, join(pack, "Linked-CV.pdf"), { inPackOnly: true });
  assert.match(r.stop, /outside the pack/);
  assert.equal(r.file, undefined);
});

test("symlinked pack directory component does not hide an outside CV", () => {
  const { root, pack } = tree();
  mkdirSync(join(root, "elsewhere"));
  writeFileSync(join(root, "elsewhere/cv.pdf"), "%PDF-outside");
  symlinkSync(join(root, "elsewhere"), join(pack, "docs"));
  const r = loadCv(pack, join(pack, "docs/cv.pdf"), { inPackOnly: true });
  assert.match(r.stop, /outside the pack/);
});

test("dry-run may use a CV outside the pack; missing file is a stop", () => {
  const { root, pack } = tree();
  assert.equal(loadCv(pack, join(root, "outside.pdf"), { inPackOnly: false }).file.buffer.toString(), "%PDF-outside");
  assert.match(loadCv(pack, join(pack, "nope.pdf"), { inPackOnly: false }).stop, /CV not found: nope.pdf/);
});
