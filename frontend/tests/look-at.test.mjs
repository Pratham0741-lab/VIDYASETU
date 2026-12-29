// The officer's "What to look at": every problem the checks found, gathered by document.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before } from "node:test";
import { apply, chain, documentFor, launch, noFaults, officer, person, png, squash } from "./support.mjs";

const hema = person(randomBytes(3).toString("hex"), 6, "Hema", 120000);
const test = chain();
let browser, s, o, real;
before(async () => void (browser = await launch()));
after(() => browser.close());

const documents = async (who) => (await who.api("GET", `/applications/${hema.app}/documents`)).body;
const panel = () => o.main().locator(".vs-notice", { has: o.page.locator(".o3-look") });
const open = async () => {
  await o.goto("/applications");
  await o.goto(`/applications/${hema.app}`);
  await o.main().locator("summary", { hasText: /About this document|इस दस्तावेज़/ }).first().waitFor({ state: "attached" });
};
/** The page with this answer from the server in place of the real one. */
async function showing(change) {
  const body = structuredClone(real);
  change(body);
  await o.page.unroute("**/applications/*/documents");
  await o.page.route("**/applications/*/documents", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: body });
  });
  await open();
}

test("a real application: each problem once, under its document", { timeout: 90_000 }, async () => {
  s = await apply(browser, hema, { course_year: 1, declared: { enrolled_course_duration_years: 3 } });
  for (const { slot } of (await documents(s)).slots.filter((x) => !x.optional)) {
    let file = documentFor(slot, hema);
    if (/income/i.test(slot)) file = png({ type: slot, holder_name: `Ramesh ${hema.last}`, issue_date: "2026-06-10", family_income_annual: hema.income });
    if (/^last qualified/i.test(slot)) file = png({ type: slot, holder_name: `${hema.first} ${hema.last}`, percentage: 81.2, marks_obtained: 356, total_marks: 500, passing_year: 2025 });
    const form = new FormData();
    form.append("document_type", slot);
    form.append("file", new Blob([file], { type: "image/png" }), "document.png");
    const r = await s.api("POST", `/applications/${hema.app}/documents`, form);
    assert.ok(r.status < 300, `${slot}: ${JSON.stringify(r.body)}`);
  }
  for (let i = 0; i < 40 && (await documents(s)).slots.some((x) => x.outcome === "SCANNING"); i++) await s.page.waitForTimeout(1000);
  o = await officer(browser, "ino.jh-gum-01");
  await o.ownLanguage();
  real = await documents(o);
  await open();
  await panel().waitFor();
  const items = (await panel().locator(".o3-look > li").allInnerTexts()).map(squash);
  assert.equal(items.length, 2, items.join(" | "));
  assert.ok(items.some((x) => /income/i.test(x) && x.includes(`Ramesh ${hema.last}, probably a relative of`)), items.join(" | "));
  assert.ok(items.some((x) => /^Last qualified/.test(x) && x.includes("reads 81.2%, but the marks come to 71.2%")), items.join(" | "));
});

test("every kind of problem has its own words, in both languages", { timeout: 90_000 }, async () => {
  const everyKind = (b) => {
    const [first, second, third] = b.slots;
    for (const x of b.slots) x.reasons = [];
    first.reasons = [{ code: "unreadable" }, { code: "quality", issues: ["blur"] }, { code: "not_read" }, { code: "type_uncertain" }, { code: "wrong_type", detected: "FEE_RECEIPT" }];
    second.reasons = [
      { code: "missing_fields", fields: ["category", "issued_date"] },
      { code: "low_confidence", fields: ["passing_year"] },
      { code: "not_on_application", fields: ["institution_name"] },
      { code: "profile_mismatch", fields: ["family_income_annual"] },
      { code: "rule_failed", rule: "name_match", reason: "other_person", field: "name", extracted: "Kavita Demo", expected: "Hema Demo" },
    ];
    third.reasons = [{ code: "visual_check" }, { code: "manual_check" }];
    b.cross_checks = [
      { code: "exam_years", status: "FAIL", slots: [first.slot, second.slot], values: [2021, 2022] },
      { code: "age_at_tenth", status: "FAIL", slots: [first.slot], values: [2021, 11] },
      { code: "same_marksheet", status: "FAIL", slots: [first.slot, second.slot], values: [] },
      { code: "exam_years", status: "PASS", slots: [first.slot, third.slot], values: [1999, 2007] },
    ];
    b.flags.document_consistency_details = { ...b.flags.document_consistency_details, names_to_compare: [first.slot, second.slot] };
  };
  await showing(everyKind);
  const text = squash(await panel().innerText());
  for (const words of [
    "cannot be opened", "read it yourself", "not certain that this is the right kind", "looks like another document: a fee receipt",
    "Could not be read: category, date of issue", "Not read clearly: year of passing", "nothing to compare with: institution",
    "Differs from the student's record: annual income", "Kavita Demo: this does not fit the applicant, Hema Demo",
    "from 2021 and the later examination from 2022: too few years apart", "from 2021, when the student was about 11 years old: too young", "The same roll number and percentage on:",
  ]) assert.ok(text.includes(words), `"${words}" in: ${text}`);
  assert.ok(!text.includes("1999"), "a check that passed is left out");
  const groups = panel().locator(".o3-look > li");
  assert.equal(await groups.count(), 3, "two documents and the checks between them");
  const compare = squash(await groups.last().innerText()).split("Check the name on:")[1];
  assert.ok(compare.includes(real.slots[0].slot) && !compare.includes(real.slots[1].slot), `a name that failed its own check is not repeated: ${compare}`);

  await o.page.getByRole("button", { name: /हिं/ }).first().click();
  await open();
  const hindi = squash(await panel().innerText());
  assert.match(hindi, /किन बातों पर ध्यान दें/);
  assert.equal(await groups.count(), 3);
  assert.doesNotMatch(hindi, /_|undefined|\{|could not|differs|too few/i);
  await o.english();
});

test("nothing found, or already accepted by an officer: no list", { timeout: 60_000 }, async () => {
  const clean = (b) => {
    for (const x of b.slots) x.reasons = [];
    b.cross_checks = [];
    b.flags.document_consistency_details = null;
  };
  await showing(clean);
  assert.equal(await panel().count(), 0);

  // Verified onward: the server clears each document, and the checks between them are settled too.
  await showing((b) => {
    clean(b);
    b.cross_checks = [{ code: "exam_years", status: "FAIL", slots: [b.slots[0].slot], values: [2021, 2022] }];
  });
  assert.equal(await panel().count(), 1, "still open at the institute");
  await o.page.route(`**/api/v1/applications/${hema.app}`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), current_stage: "DNO_VERIFIED" } });
  });
  await open();
  assert.equal(await panel().count(), 0);
  noFaults(o);
});
