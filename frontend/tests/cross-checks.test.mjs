// Document descriptions, the rules for single documents added with them, and the checks across documents.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before } from "node:test";
import { apply, chain, documentFor, launch, noFaults, officer, person, png } from "./support.mjs";

const tag = randomBytes(3).toString("hex");
const esha = person(tag, 3, "Esha", 120000);
const farid = person(tag, 4, "Farid", 120000);
const test = chain();
let browser, e, f;
before(async () => void (browser = await launch()));
after(() => browser.close());

const state = async (s, who) => (await s.api("GET", `/applications/${who.app}/documents`)).body;
async function send(s, who, slot, file = documentFor(slot, who)) {
  const form = new FormData();
  form.append("document_type", slot);
  form.append("file", new Blob([file], { type: "image/png" }), "document.png");
  const r = await s.api("POST", `/applications/${who.app}/documents`, form);
  assert.ok(r.status < 300, `${slot}: ${JSON.stringify(r.body)}`);
}
async function scanned(s, who) {
  for (let i = 0; i < 40; i++) {
    const d = await state(s, who);
    if (!d.slots.some((x) => x.outcome === "SCANNING")) return d;
    await s.page.waitForTimeout(1000);
  }
  assert.fail("the scans did not end");
}

test("each document says what it is, and a parent's income certificate is explained", { timeout: 90_000 }, async () => {
  e = await apply(browser, esha, { course_year: 1, declared: { enrolled_course_duration_years: 3 } });
  const { slots } = await state(e, esha);
  const father = `Ramesh ${esha.last}`;
  for (const { slot } of slots.filter((x) => !x.optional)) {
    if (/income/i.test(slot)) await send(e, esha, slot, png({ type: slot, holder_name: father, issue_date: "2026-06-10", family_income_annual: esha.income }));
    else if (/^last qualified/i.test(slot)) await send(e, esha, slot, png({ type: slot, holder_name: `${esha.first} ${esha.last}`, percentage: 81.2, marks_obtained: 356, total_marks: 500, passing_year: 2025 }));
    else await send(e, esha, slot);
  }
  await scanned(e, esha);
  await e.goto(`/documents?app=${esha.app}`);
  const row = (name) => e.main().locator("li.s2-doc", { has: e.page.locator(".s2-doc-title", { hasText: name }) }).first();
  const income = row(/income/i);
  await income.getByText(/That is common for an income certificate/).waitFor();
  assert.match(await income.innerText(), new RegExp(father));
  assert.match(await row(/last qualified/i).innerText(), /read as 81\.2%, but the marks come to 71\.2%/);
  await income.getByText("About this document").click();
  assert.match(await income.innerText(), /yearly income[\s\S]*Yours or a parent's/);
  noFaults(e);
});

test("a parent's name on the income certificate does not count as documents that disagree", { timeout: 60_000 }, async () => {
  let flags;
  for (let i = 0; i < 20; i++) {
    flags = (await state(e, esha)).flags;
    if (flags.document_consistency_status) break;
    await e.page.waitForTimeout(1000);
  }
  assert.equal(flags.document_consistency_status, "CONSISTENT");
});

test("the officer sees the same reasons", { timeout: 60_000 }, async () => {
  const o = await officer(browser, "ino.jh-gum-01");
  await o.goto(`/applications/${esha.app}`);
  await o.main().locator("summary", { hasText: "About this document" }).first().waitFor({ state: "attached" });
  const text = await o.main().evaluate((m) => m.textContent);
  assert.match(text, /probably a relative of/);
  assert.match(text, /reads 81\.2%, but the marks come to 71\.2%/);
  noFaults(o);
});

test("marksheets that do not fit together are pointed out, and the notice goes once they do", { timeout: 90_000 }, async () => {
  f = await apply(browser, farid, { course_year: 1, declared: {} }, "NFST");
  const { slots } = await state(f, farid);
  const tenth = slots.find((x) => /^10th/.test(x.slot)).slot;
  const degree = slots.find((x) => /^Master/.test(x.slot)).slot;
  const sheet = (slot, more) => png({ type: slot, holder_name: `${farid.first} ${farid.last}`, percentage: 74, ...more });
  await send(f, farid, tenth, sheet(tenth, { roll_number: "T-2021-77", passing_year: 2021 }));
  await send(f, farid, degree, sheet(degree, { roll_number: "T-2021-77", passing_year: 2021 }));
  await scanned(f, farid);
  await f.goto(`/documents?app=${farid.app}`);
  await f.sees(/The same marksheet seems to be in two rows/);

  await send(f, farid, degree, sheet(degree, { roll_number: "D-9", percentage: 68, passing_year: 2023 }));
  await scanned(f, farid);
  await f.goto(`/documents?app=${farid.app}`);
  assert.match(await f.sees(/Some documents do not fit together/), /from 2021 and the later one from 2023/);

  await send(f, farid, degree, sheet(degree, { roll_number: "D-9", percentage: 68, passing_year: 2026 }));
  const d = await scanned(f, farid);
  assert.deepEqual(d.cross_checks.map((c) => [c.code, c.status]), [["exam_years", "PASS"], ["age_at_tenth", "PASS"]]);
  await f.goto(`/documents?app=${farid.app}`);
  await f.sees(/About this document/);
  assert.doesNotMatch(await f.text(), /do not fit together/);
  noFaults(f);
});
