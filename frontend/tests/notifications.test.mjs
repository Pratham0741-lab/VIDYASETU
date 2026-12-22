import assert from "node:assert/strict";
import { after, before } from "node:test";
import { chain, launch, noFaults, officer } from "./support.mjs";

const test = chain();
let browser, state, district;
before(async () => {
  browser = await launch();
  [state, district] = await Promise.all([officer(browser, "sno.jharkhand"), officer(browser, "dno.gumla")]);
});
after(() => browser.close());
const link = (who) => who.page.locator("header").getByRole("link", { name: /Notifications/ });
const unread = async (who) => (await who.api("GET", "/notifications?unread=true")).body.notifications;
const items = (who) => who.main().locator("li.o3-note");

test("the header counts what is not read, and the page lists it in plain words", async () => {
  const mine = await unread(state);
  assert.ok(mine.length > 1, "the demo has unread messages for this officer");
  const shown = `${mine.length}${mine.length === 50 ? "+" : ""}`;
  await link(state).filter({ hasText: `${shown} not read` }).click();
  await items(state).first().waitFor();
  assert.equal(await items(state).count(), mine.length);
  const text = await state.text();
  assert.match(text, /New application to check · VS-/);
  assert.doesNotMatch(text, /\dT\d\d:\d\d|officer\./, "no computer dates or codes");
});

test("a message leads to its application and is then read; only waiting work says so", async () => {
  const before = await unread(state);
  const waiting = new Set((await state.api("GET", "/officer/applications?actionable=true&page_size=100")).body.items.map((i) => i.id));
  assert.equal(await items(state).filter({ hasText: "Still waiting for you" }).count(), before.filter((n) => waiting.has(n.application_id)).length);
  await items(state).first().getByRole("link").click();
  await state.page.waitForURL(`**/applications/${before[0].application_id}`);
  await state.page.waitForLoadState("networkidle");
  assert.ok(!(await unread(state)).some((n) => n.id === before[0].id), "marked as read");
});

test("mark all clears this officer's list and nobody else's", async () => {
  const others = (await unread(district)).length;
  await state.goto("/notifications");
  await state.button("Mark all as read").click();
  await state.sees("Nothing new");
  assert.equal((await unread(state)).length, 0);
  assert.equal(await link(state).innerText(), "Notifications", "no number is left");
  assert.equal((await unread(district)).length, others, "another officer's messages are untouched");
  await state.button("All").click();
  await items(state).first().waitFor();
});

test("roles that get no messages do not see the page", async () => {
  const auditor = await officer(browser, "auditor.jharkhand");
  assert.equal(await link(auditor).count(), 0);
  await auditor.goto("/notifications");
  assert.doesNotMatch(new URL(auditor.page.url()).pathname, /notifications/);
  noFaults(state, district, auditor);
});
