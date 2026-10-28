// Launch a local Chrome (system install or CHROME_PATH). No browser download, no profile.
import { chromium } from "playwright-core";
import { existsSync } from "node:fs";

export function chromePath() {
  const c = [process.env.CHROME_PATH, "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"];
  const p = c.find((x) => x && existsSync(x));
  if (!p) throw new Error("no Chrome found: set CHROME_PATH");
  return p;
}

export async function launch(opts = {}) {
  return chromium.launch({ executablePath: chromePath(), headless: true, ...opts });
}
