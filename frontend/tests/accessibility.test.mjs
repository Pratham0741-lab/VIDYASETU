// The main signed-in pages, in both languages: no axe findings, no sideways scroll on a small phone,
// and in Windows high contrast the selected items still stand out.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import { launch, noFaults, officer, student } from "./support.mjs";

const AXE = readFileSync(createRequire(new URL("../ADMIN/package.json", import.meta.url)).resolve("axe-core/axe.min.js"), "utf8");
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
let browser;
before(async () => void (browser = await launch()));
after(() => browser.close());

async function look(who, path, lang) {
  const { page } = who;
  const at = `${path} (${lang})`;
  await page.waitForFunction((l) => document.documentElement.lang === l, lang);
  await page.waitForTimeout(400);
  await page.evaluate(() => scrollTo(0, 0));
  await page.evaluate(AXE);
  const found = await page.evaluate(async (tags) => (await axe.run(document, { runOnly: tags, resultTypes: ["violations"] })).violations.map((v) => `${v.id}: ${v.nodes[0].target.join(" ")}`), TAGS);
  assert.deepEqual(found, [], at);
  await page.setViewportSize({ width: 320, height: 780 });
  await page.waitForTimeout(150);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${at}: no sideways scroll at 320 px`);
  await page.setViewportSize({ width: 1280, height: 900 });
}
async function highContrast(who, path) {
  const { page } = who;
  await page.emulateMedia({ forcedColors: "active" });
  await page.waitForTimeout(500); // colours fade in
  const unmarked = await page.evaluate(() => {
    const plain = getComputedStyle(document.body).backgroundColor;
    return [...document.querySelectorAll("a[aria-current], button[aria-current], [aria-pressed=true]")]
      .filter((e) => e.checkVisibility() && [plain, "rgba(0, 0, 0, 0)", "rgb(255, 255, 255)"].includes(getComputedStyle(e).backgroundColor))
      .map((e) => e.textContent.trim());
  });
  await page.emulateMedia({ forcedColors: "none" });
  assert.deepEqual(unmarked, [], `${path}: selected items stand out in high contrast`);
}
const people = [
  ["student", () => student(browser, "a02.prem.bage"), ["/dashboard", "/apply?new=1", "/documents", "/profile", "/grievances", "/renewal", "/result"]],
  ["institute officer", () => officer(browser, "ino.jh-gum-03"), ["/dashboard", "/applications", "/scrutiny", "/fraud", "/renewals", "/notifications?show=all"]],
  ["Ministry officer", () => officer(browser, "ministry"), ["/awards?scheme=TOP_CLASS&year=2025-26&step=1", "/selection", "/studio", "/reports", "/grievances"]],
  ["auditor", () => officer(browser, "auditor.jharkhand"), ["/audit", "/audit/access"]],
];
for (const [name, enter, paths] of people)
  test(`${name}: pages are accessible in English and Hindi`, { timeout: 120_000 }, async () => {
    const who = await enter();
    await who.ownLanguage();
    for (const lang of ["en", "hi"]) {
      await who.page.getByRole("button", { name: lang === "en" ? /^(EN|English)$/ : /हि/ }).first().click();
      for (const path of paths) {
        await who.goto(path);
        await who.main().locator("h1").first().waitFor();
        await look(who, path, lang);
        if (lang === "en") await highContrast(who, path);
      }
    }
    assert.equal(await who.page.locator(".vs-submenu a[aria-current]").count() <= 1, true, "one current page in the menu");
    noFaults(who);
  });
