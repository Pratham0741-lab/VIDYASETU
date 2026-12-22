import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before } from "node:test";
import { chain, launch, noFaults, officer, student } from "./support.mjs";

const test = chain();
const tag = randomBytes(3).toString("hex");
const cases = [
  { key: "a01.kusum.beck", subject: "DISBURSEMENT", text: `The payment has not reached my account yet (${tag})`, outcome: /Resolved/, reply: "The first instalment is due this month and will be sent.", ends: /Resolved/ },
  { key: "a20.neha.mahli", subject: "APPLICATION", text: `My certificate was marked wrong (${tag})`, outcome: /Not upheld/, reply: "The certificate is not signed by the issuing authority.", ends: /Closed, not upheld/ },
];
let browser, state;
before(async () => {
  browser = await launch();
  const people = await Promise.all([officer(browser, "sno.jharkhand"), ...cases.map((c) => student(browser, c.key))]);
  state = people[0];
  cases.forEach((c, i) => (c.who = people[i + 1]));
});
after(() => browser.close());
const ticket = (c) => c.who.main().locator("ul.s2-tickets li", { hasText: c.text });
const card = (c) => state.main().locator("li.o3-flag", { hasText: c.text });

test("students raise a grievance once, with enough detail", async () => {
  for (const c of cases) {
    const { page } = c.who;
    await c.who.goto("/grievances");
    await page.selectOption("#gr-subject", c.subject);
    if (c.subject === "DISBURSEMENT") {
      await page.waitForFunction(() => document.querySelectorAll("#gr-pay option").length > 1);
      await page.selectOption("#gr-pay", { index: 1 });
    }
    const send = c.who.main().locator("form.vs-card button[type=submit]");
    await page.fill("#gr-text", "short");
    await send.click();
    assert.equal(await c.who.dialog().count(), 0, "too short is refused");
    await page.fill("#gr-text", c.text);
    await send.click();
    assert.equal((await c.who.confirm()).filter((x) => x.path === "/grievances").length, 1, "raised once");
    await ticket(c).waitFor();
    assert.match(await ticket(c).innerText(), /Received/);
  }
});

test("an officer starts one, answers both, and the students see the answers", async () => {
  await state.goto("/grievances");
  await state.button("Start looking into it", card(cases[0])).click();
  await state.confirm();
  await state.sees(/Marked as being looked into/);
  for (const c of cases) {
    await state.goto(c === cases[0] ? "/grievances?status=IN_PROGRESS" : "/grievances");
    await state.button("Reply and close", card(c)).click();
    await state.dialog().getByRole("radio", { name: c.outcome }).check();
    await state.confirm({ reason: c.reply });
    await c.who.goto("/grievances");
    await ticket(c).waitFor();
    const seen = await ticket(c).innerText();
    assert.match(seen, c.ends);
    assert.ok(seen.includes(c.reply), "the reply is shown");
  }
  noFaults(state, ...cases.map((c) => c.who));
});
