// Shared helpers for the portal tests: a real browser, real sign-in, real api.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { test } from "node:test";
import { crc32, deflateSync } from "node:zlib";

const { chromium } = createRequire(new URL("../ADMIN/package.json", import.meta.url))("playwright-core");
export const ADMIN = process.env.ADMIN_URL;
export const STUDENT = process.env.STUDENT_URL;
const API = process.env.API_URL;
const PASSWORD = process.env.DEMO_PASSWORD;
assert.ok(ADMIN && STUDENT && API && PASSWORD, "start the tests with: node run.mjs");

export const demo = (key) => `${key}.demo@example.org`;
export const squash = (s) => s.replace(/\s+/g, " ").trim();
export const launch = () => chromium.launch({ channel: process.env.E2E_BROWSER ?? "msedge", headless: true });

/** One person at one browser window. Page errors and server faults (5xx) are kept in `faults`. */
export class Person {
  constructor(page, base) {
    this.page = page;
    this.base = base;
    this.faults = [];
    this.writes = [];
    this.authorization = "";
    page.setDefaultTimeout(15_000);
    page.on("pageerror", (e) => this.faults.push(String(e)));
    page.on("request", (r) => (this.authorization = r.headers().authorization ?? this.authorization));
    page.on("response", (r) => {
      const path = new URL(r.url()).pathname;
      if (r.status() >= 500) this.faults.push(`${r.status()} ${path}`);
      if (r.request().method() === "POST" && !path.includes("/auth/")) this.writes.push({ status: r.status(), path: path.replace("/api/v1", "") });
    });
  }
  main() {
    return this.page.locator("main");
  }
  async text() {
    return squash(await this.main().innerText());
  }
  async goto(path) {
    await this.page.goto(this.base + path);
    await this.page.waitForLoadState("networkidle");
  }
  /** Waits until the page shows the text (or pattern) and returns the whole text. */
  async sees(want) {
    await this.main().getByText(want).filter({ visible: true }).first().waitFor();
    return this.text();
  }
  button(name, within = this.main()) {
    return within.getByRole("button", { name, exact: typeof name === "string" });
  }
  dialog() {
    return this.page.locator("dialog[open]");
  }
  /** True while the open dialog refuses to go on (a reason is still missing). */
  async waitsForReason() {
    const go = this.dialog().locator("button[type=submit]");
    await go.waitFor();
    return (await go.getAttribute("aria-disabled")) === "true";
  }
  /** Fills the reason if one is asked, then double-clicks the confirm button: it must count once. */
  async confirm({ reason } = {}) {
    const d = this.dialog();
    await d.waitFor();
    if (reason) await d.locator("textarea").fill(reason);
    this.writes.length = 0;
    await d.locator("button[type=submit]").dblclick({ force: true });
    await d.waitFor({ state: "hidden" });
    await this.page.waitForLoadState("networkidle");
    return this.writes;
  }
  async english() {
    const en = this.page.getByRole("button", { name: /^(EN|English)$/ }).first();
    if ((await en.count()) && (await en.getAttribute("aria-pressed")) !== "true") await en.click();
    await this.page.waitForFunction(() => document.documentElement.lang === "en");
  }
  /** A direct api call with this person's own session: for what a screen does not offer. */
  async api(method, path, body) {
    const form = body instanceof FormData;
    const r = await fetch(API + path, {
      method,
      headers: { authorization: this.authorization, ...(body && !form ? { "content-type": "application/json" } : {}) },
      body: form ? body : body && JSON.stringify(body),
    });
    return { status: r.status, body: await r.json().catch(() => null) };
  }
}

export async function visitor(browser, base) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  return new Person(await context.newPage(), base);
}

export async function signIn(browser, base, email, password = PASSWORD) {
  const who = await visitor(browser, base);
  await who.page.goto(`${base}/login`);
  const id = base === ADMIN ? "olog" : "login";
  await who.page.fill(`#${id}-email`, email);
  await who.page.fill(`#${id}-password`, password);
  await who.page.locator("main form button[type=submit]").first().click();
  await who.page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await who.page.waitForLoadState("networkidle");
  await who.english();
  return who;
}
export const officer = (browser, key) => signIn(browser, ADMIN, demo(key));
export const student = (browser, key) => signIn(browser, STUDENT, demo(key));

export const noFaults = (...people) => {
  for (const p of people) assert.deepEqual(p.faults, [], "no page errors and no server faults");
};

/** Tests that build on each other: after a failure the rest are skipped, so the report names the real cause. */
export function chain() {
  let broken = "";
  return (name, options, fn = options) =>
    test(name, typeof options === "function" ? {} : options, async (t) => {
      if (broken) return t.skip(`needs "${broken}"`);
      broken = name;
      await fn(t);
      broken = "";
    });
}

// ------------------------------------------------------------ synthetic documents

const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
};
/** A small grey PNG, different every time (the api flags the same file used twice), with the values the stand-in document check reads.
 * scenario "quality_fail": a blurred, cut-off photo that is still read. */
export function png(values, scenario = "clean") {
  const side = 64;
  const head = Buffer.alloc(13);
  head.writeUInt32BE(side, 0);
  head.writeUInt32BE(side, 4);
  head[8] = 8;
  const rows = Buffer.concat(Array.from({ length: side }, () => Buffer.concat([Buffer.from([0]), Buffer.alloc(side, 200)])));
  const pairs = Object.entries(values).map(([k, v]) => `${k}=${encodeURIComponent(v)}`);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", head),
    chunk("tEXt", Buffer.from(`Comment\0VIDYASETU-MOCK-FIXTURE:${[scenario, ...pairs].join(";")};END`, "latin1")),
    chunk("tEXt", Buffer.from(`Nonce\0${randomBytes(12).toString("hex")}`, "latin1")),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** The document a checklist row asks for, filled in for this invented person. */
export function documentFor(slot, who) {
  const base = { type: slot, holder_name: `${who.first} ${who.last}` };
  if (/income/i.test(slot)) return png({ ...base, issue_date: "2026-06-10", family_income_annual: who.income, certificate_number: `INC-${who.id}` });
  if (/domicile/i.test(slot)) return png({ ...base, state: "Jharkhand", district: who.district, certificate_number: `DOM-${who.id}`, issue_date: "2025-06-01" });
  if (/bona ?fide/i.test(slot)) return png({ ...base, institution_name: who.institution, academic_year: who.year, issue_date: "2026-06-15" });
  if (/mark|examinations/i.test(slot)) return png({ ...base, percentage: 74, issue_date: "2025-06-01" });
  if (/\bst\b|caste/i.test(slot)) return png({ ...base, caste_cert_number: who.caste, category: "ST", issue_date: "2025-06-01" });
  return png({ ...base, document_number: `DOC-${randomBytes(4).toString("hex")}`, issue_date: "2026-06-15" });
}
