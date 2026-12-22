import assert from "node:assert/strict";
import { after, before } from "node:test";
import { chain, launch, noFaults, officer, student } from "./support.mjs";

const test = chain();
const at = (step) => `/awards?scheme=NFST&year=2025-26&step=${step}`;
let browser, ministry;
before(async () => void (browser = await launch()));
after(() => browser.close());

const press = async (who, name) => {
  await who.button(name).click();
  return who.confirm((await who.dialog().locator("textarea").count()) ? { reason: "The final list is published." } : {});
};
const disbursements = async () => {
  const chosen = (await ministry.api("GET", "/selections?scheme=NFST&academic_year=2025-26&page_size=100")).body.selections;
  return (await Promise.all(chosen.map((s) => ministry.api("GET", `/applications/${s.application_id}/disbursements`)))).flatMap((r) => (Array.isArray(r.body) ? r.body : []));
};

test("selected students are sanctioned once each", async () => {
  ministry = await officer(browser, "ministry");
  await ministry.goto(at(2));
  const button = ministry.button(/^Sanction \d+ students/);
  const n = Number((await button.innerText()).match(/\d+/)[0]);
  assert.ok(n > 0, "the demo has students waiting for sanction");
  const w = await press(ministry, /^Sanction \d+ students/);
  await ministry.sees(new RegExp(`${n} sanctioned, 0 could not be`));
  for (const kind of [/confirm$/, /sanction-order$/]) {
    const sent = w.filter((x) => kind.test(x.path));
    assert.equal(sent.length, n);
    assert.equal(new Set(sent.map((x) => x.path)).size, n, "nobody twice");
  }
  await ministry.goto(at(2));
  assert.ok(await button.isDisabled(), "nobody is left");
});

test("only the Ministry can start payments", async () => {
  const state = await officer(browser, "sno.jharkhand");
  await state.goto(at(3));
  await state.sees(/Only the Ministry|Start payment/);
  assert.equal(await state.button(/^Start \d+ payments/).count(), 0);
  const any = (await disbursements())[0];
  assert.equal((await state.api("POST", `/disbursements/${any.id}/initiate`)).status, 403);
  noFaults(state);
});

test("due instalments are sent once, and no others", { timeout: 90_000 }, async () => {
  await ministry.goto(at(3));
  const w = await press(ministry, /^Start \d+ payments/);
  await ministry.sees(/\d+ payments started, 0 need attention/);
  const sent = w.filter((x) => /initiate$/.test(x.path));
  assert.ok(sent.length > 0);
  assert.equal(new Set(sent.map((x) => x.path)).size, sent.length, "a double click sends nothing twice");
  const all = await disbursements();
  const now = Date.now();
  for (const d of all) if (d.status !== "PENDING") assert.ok(new Date(d.scheduled_date).getTime() <= now, "nothing is sent before its due date");
  const running = all.find((d) => d.status === "PROCESSING");
  assert.equal((await ministry.api("POST", `/disbursements/${running.id}/initiate`)).status, 409, "a payment in progress is not started again");
  const later = all.find((d) => d.status === "PENDING" && new Date(d.scheduled_date).getTime() > now);
  const refused = await ministry.api("POST", `/disbursements/${later.id}/initiate`);
  assert.deepEqual([refused.status, refused.body.details?.reason], [409, "instalment_not_due"]);
});

test("the result is checked, and the student sees the payment", { timeout: 90_000 }, async () => {
  await ministry.goto(at(4));
  await press(ministry, /^Check \d+ payments/);
  await ministry.sees(/\d+ checked, 0 could not/);
  const paid = (await disbursements()).filter((d) => d.status === "SUCCESS");
  assert.ok(paid.length > 0);
  assert.equal((await ministry.api("POST", `/disbursements/${paid[0].id}/initiate`)).status, 409, "a paid instalment is not paid again");
  const s = await student(browser, "a01.kusum.beck");
  await s.goto("/dashboard");
  await s.main().locator("a[href*='/applications/']").first().click();
  await s.sees(/^Paid|Payment received/);
  noFaults(ministry, s);
});
