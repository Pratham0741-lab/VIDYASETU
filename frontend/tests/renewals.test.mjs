import assert from "node:assert/strict";
import { after, before } from "node:test";
import { chain, launch, noFaults, officer, student } from "./support.mjs";

const test = chain();
const ASK = "Name the chapters you finished and attach the survey dates.";
let browser, institute, ministry, a02, no;
before(async () => {
  browser = await launch();
  [institute, ministry, a02] = await Promise.all([officer(browser, "ino.jh-loh-02"), officer(browser, "ministry"), student(browser, "a02.prem.bage")]);
  await a02.goto("/dashboard");
  no = (await a02.sees(/VS-2025-26-/)).match(/VS-2025-26-[0-9A-F]+/)[0];
});
after(() => browser.close());
const card = (who) => who.main().locator("li.o3-flag", { hasText: no });
const act = async (who, name, answer) => {
  await who.goto("/renewals");
  await who.button(name, card(who)).click();
  const w = await who.confirm(answer);
  assert.deepEqual(w.map((x) => x.status), [200], `${name}: done once`);
};

test("the institute sends a report back, with a reason", async () => {
  await institute.goto("/renewals");
  await institute.button("Send back", card(institute)).click();
  assert.ok(await institute.waitsForReason(), "a reason is required");
  await institute.page.keyboard.press("Escape");
  await act(institute, "Send back", { reason: ASK });
  await institute.sees(/send it again by \d+ \w+ 20\d\d/);
  await institute.goto("/renewals?status=RETURNED");
  assert.match(await card(institute).innerText(), /has until \d+ \w+ 20\d\d/);
});

test("the student is told, corrects the report and sends it again", async () => {
  await a02.goto("/dashboard");
  await a02.main().getByText(ASK).first().waitFor();
  const told = await a02.main().locator(".s2-notes > li").allInnerTexts();
  assert.ok(told.some((b) => /send it again by \d+ \w+ 20\d\d/.test(b)), "the message names the day in plain form");
  assert.ok(!told.some((b) => /\d{4}-\d{2}-\d{2}(?![\w-])/.test(b)), "no computer dates");
  await a02.goto("/renewal");
  await a02.sees(/Send it again by \d+ \w+ 20\d\d/);
  const form = a02.main().locator("form.vs-card").first();
  assert.notEqual(await form.locator("textarea").inputValue(), "", "the first answers are kept");
  await form.locator("textarea").fill("Chapters 1 and 2 are finished. The survey ran from 4 to 20 May.");
  await a02.button("Send again", form).click();
  assert.deepEqual((await a02.confirm()).map((x) => x.status), [200], "sent once");
  await a02.sees(/With your institute/);
});

test("the institute confirms; the Ministry checks the limit and approves", async () => {
  await institute.goto("/renewals");
  assert.match(await card(institute).innerText(), /Chapters 1 and 2 are finished/);
  await act(institute, "Confirm report");
  await act(ministry, "Check year limit");
  await act(ministry, "Approve renewal");
  await a02.goto("/renewal");
  await a02.sees(/approved/i);
  noFaults(institute, ministry, a02);
});

test("a new renewal is sent once; another institute cannot see it", async () => {
  const s = await student(browser, "a03.lochan.jojo");
  await s.goto("/renewal");
  const form = s.main().locator("form.vs-card").first();
  await form.getByLabel("Yes", { exact: true }).check();
  await form.locator("textarea").fill("Field work is complete for this year.");
  await s.button("Send renewal", form).click();
  const w = await s.confirm();
  assert.deepEqual(w.map((x) => x.status), [201], "sent once");
  const mine = (await s.api("GET", "/applications")).body;
  const theirs = (Array.isArray(mine) ? mine : mine.applications)[0].application_no;
  await institute.goto("/renewals?status=ALL");
  assert.ok(!(await institute.text()).includes(theirs));
  noFaults(s);
});
