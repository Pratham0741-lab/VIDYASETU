// Screenshots + axe accessibility check for the redesigned screens.
//
//   node scripts/ui-screens.mjs <stage>          (run from STUDENT or ADMIN)
//
// Each app's scripts/ui-screens.mjs passes its screen list here. Uses the
// locally installed Microsoft Edge (or Chrome) through playwright-core, so
// nothing is downloaded. The dev server must already be running.
//
// Signed-in screens log in through the portal's own form with the local demo
// password, read from DEMO_SEED_DIR/demo.env (default ../../.demo-build). The
// password is never printed or written anywhere.
//
// Output: docs/ui-screens/<stage>/<screen>-<width>.png, axe.json, and a
// summary table on stdout (violations per screen and width, by impact).
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const require = createRequire(join(process.cwd(), "package.json"));
const { chromium } = require("playwright-core");
const axeSource = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");

export const WIDTHS = [
  { w: 1440, h: 900 },
  { w: 390, h: 844 },
];

function demoPassword() {
  const dir = process.env.DEMO_SEED_DIR || resolve(process.cwd(), "../../.demo-build");
  const file = join(dir, "demo.env");
  if (!existsSync(file)) return null;
  const line = readFileSync(file, "utf8").split(/\r?\n/).find((l) => l.startsWith("DEMO_PASSWORD="));
  return line ? line.slice("DEMO_PASSWORD=".length).trim() : null;
}

async function launch() {
  for (const channel of ["msedge", "chrome"]) {
    try {
      return await chromium.launch({ channel, headless: true });
    } catch {
      /* try the next installed browser */
    }
  }
  throw new Error("No local Edge or Chrome found for playwright-core.");
}

/**
 * @param {{ baseUrl: string, stage: string, screens: Array<{ name: string, path: string, as?: string, lang?: "en"|"hi", before?: (page: import("playwright-core").Page) => Promise<void> }> }} cfg
 */
export async function runScreens(cfg) {
  const out = resolve(process.cwd(), "docs/ui-screens", cfg.stage);
  mkdirSync(out, { recursive: true });
  const password = demoPassword();
  const browser = await launch();
  const results = [];
  try {
    for (const { w, h } of WIDTHS) {
      // One context per account and width, so a sign-in is reused across screens.
      const contexts = new Map();
      const contextFor = async (as, lang) => {
        const key = `${as ?? "-"}|${lang ?? "en"}`;
        if (contexts.has(key)) return contexts.get(key);
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, reducedMotion: "reduce" });
        await ctx.addInitScript((l) => localStorage.setItem("lang", l), lang ?? "en");
        const page = await ctx.newPage();
        if (as) {
          if (!password) throw new Error("demo.env with DEMO_PASSWORD not found; cannot sign in.");
          await page.goto(`${cfg.baseUrl}/login`, { waitUntil: "networkidle" });
          await page.fill('input[type="email"]', as);
          await page.fill('input[type="password"]', password);
          await page.click('button[type="submit"]');
          await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20000 });
        }
        contexts.set(key, page);
        return page;
      };
      for (const s of cfg.screens) {
        const page = await contextFor(s.as, s.lang);
        // The demo API allows 120 reads a minute; SCREEN_DELAY_MS spaces screens out on long runs.
        if (process.env.SCREEN_DELAY_MS) await page.waitForTimeout(Number(process.env.SCREEN_DELAY_MS));
        await page.goto(`${cfg.baseUrl}${s.path}`, { waitUntil: "networkidle" });
        if (s.before) await s.before(page);
        await page.waitForTimeout(300);
        const file = `${s.name}-${w}.png`;
        await page.screenshot({ path: join(out, file), fullPage: true });
        const hScroll = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
        await page.addScriptTag({ content: axeSource });
        const axe = await page.evaluate(async () => {
          // eslint-disable-next-line no-undef
          const r = await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] } });
          return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, help: v.help, targets: v.nodes.slice(0, 3).map((n) => n.target.join(" ")) }));
        });
        results.push({ screen: s.name, width: w, file, horizontalScroll: hScroll, violations: axe });
        const count = (imp) => axe.filter((v) => v.impact === imp).reduce((a, v) => a + v.nodes, 0);
        console.log(
          `${s.name.padEnd(28)} ${String(w).padStart(4)}  critical ${count("critical")}  serious ${count("serious")}  moderate ${count("moderate")}  minor ${count("minor")}${hScroll ? "  HORIZONTAL SCROLL" : ""}`,
        );
        for (const v of axe) console.log(`    - ${v.impact} ${v.id} (${v.nodes}): ${v.targets.join(" | ")}`);
      }
      for (const page of contexts.values()) await page.context().close();
    }
  } finally {
    await browser.close();
  }
  writeFileSync(join(out, "axe.json"), JSON.stringify(results, null, 2) + "\n");
  const total = results.reduce((a, r) => a + r.violations.reduce((b, v) => b + v.nodes, 0), 0);
  console.log(`\n${results.length} screenshots in ${out}; axe violation nodes in total: ${total}`);
}
