// Exact reasons: a poor photo gets a retake request, and an automatic refusal names the rule, not an officer.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before } from "node:test";
import { STUDENT, chain, documentFor, launch, noFaults, officer, png, signIn, visitor } from "./support.mjs";

const tag = randomBytes(3).toString("hex");
const CODE = "JH-GUM-01";
const YEAR = "2026-27";
const LIMIT = /₹2,50,000/;
const person = (n, first, income) => ({
  id: `R${n}-${tag}`, email: `e2e.${tag}.r${n}@example.org`, password: `E2e-${randomBytes(9).toString("hex")}`, first,
  last: `Test${tag.replace(/\d/g, (d) => "ghijklmnop"[d])}`, income, caste: `JH-ST-E2E-${tag}-${n}`, district: "Gumla",
  account: String(80000000000 + Math.floor(Math.random() * 9e9) + n), year: YEAR,
});
const chitra = person(1, "Chitra", 900000);
const dev = person(2, "Dev", 120000);

const test = chain();
let browser, c, d;
before(async () => void (browser = await launch()));
after(() => browser.close());

/** Registers, consents and applies through the api, as journey.test.mjs does on the screens. */
async function apply(who, answers) {
  const v = await visitor(browser, STUDENT);
  const reg = await v.api("POST", "/auth/register", {
    email: who.email, password: who.password, first_name: who.first, last_name: who.last, category: "ST", gender: "MALE", dob: "2005-08-02",
    domicile_state: "Jharkhand", domicile_district: who.district, caste_cert_number: who.caste, annual_income: `${who.income}.00`, bank_account: `SBIN0001234:${who.account}`, preferred_language: "en",
  });
  assert.equal(reg.status, 201, JSON.stringify(reg.body));
  const s = await signIn(browser, STUDENT, who.email, who.password);
  const consents = (await s.api("GET", "/applicants/me/consents")).body;
  for (const p of consents.purposes) await s.api("POST", "/applicants/me/consents", { purpose: p.purpose, status: "GIVEN", notice_version: consents.notice_version, language: consents.language });
  const scheme = (await s.api("GET", "/schemes")).body.schemes.find((x) => (x.scheme_code ?? x.code) === "POST_MATRIC");
  const institution = (await s.api("GET", "/institutions?state=Jharkhand&district=Gumla")).body.institutions.find((i) => i.code === CODE);
  who.institution = institution.name;
  const draft = await s.api("POST", "/application-drafts", {
    scheme_version_id: scheme.scheme_version_id, academic_year: YEAR, institution_code: CODE, institution_name: institution.name, course_name: "B.A. History", is_hosteller: false, ...answers,
  });
  assert.ok(draft.status < 300, JSON.stringify(draft.body));
  const sent = await s.api("POST", `/application-drafts/${draft.body.id}/submit`, { await_documents: true });
  assert.ok(sent.status < 300, JSON.stringify(sent.body));
  Object.assign(who, { app: sent.body.application.id, no: sent.body.application.application_no });
  return s;
}
const slotsOf = async (s, who) => (await s.api("GET", `/applications/${who.app}/documents`)).body.slots;
async function send(s, who, slot) {
  const form = new FormData();
  form.append("document_type", slot);
  form.append("file", new Blob([documentFor(slot, who)], { type: "image/png" }), "document.png");
  const r = await s.api("POST", `/applications/${who.app}/documents`, form);
  assert.ok(r.status < 300, `${slot}: ${JSON.stringify(r.body)}`);
}
const isCaste = (slot) => /\bst\b|caste/i.test(slot.replace(/_/g, " "));

test("a poor photo gets a retake request, with the reason and what to do", { timeout: 90_000 }, async () => {
  c = await apply(chitra, { course_year: 1, declared: { enrolled_course_duration_years: 3 } });
  const slots = (await slotsOf(c, chitra)).filter((x) => !x.optional);
  await Promise.all(slots.filter((x) => !isCaste(x.slot)).map((x) => send(c, chitra, x.slot)));
  await c.goto(`/documents?app=${chitra.app}`);
  const row = c.main().locator("li.s2-doc", { has: c.page.locator(".s2-doc-title", { hasText: /\bST\b|caste|tribe/i }) }).first();
  const poor = png({ type: slots.find((x) => isCaste(x.slot)).slot, holder_name: `${chitra.first} ${chitra.last}`, category: "", issue_date: "2025-06-01" }, "quality_fail");
  await row.locator("input[type=file]").setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: poor });
  await row.getByText("Please send a clearer copy of this document").waitFor({ timeout: 60_000 });
  const text = await row.innerText();
  assert.match(text, /the image is blurred/);
  assert.match(text, /cut off \(bottom\)/, "which edge");
  assert.match(text, /Hold the phone still/);
  assert.match(text, /does not wait for this/);
  assert.match(text, /couldn't read everything \(category\)/);
  assert.ok(await row.getByRole("button", { name: /Upload a clearer copy/ }).isVisible());
  for (const x of await slotsOf(c, chitra)) assert.equal(!!x.retake, isCaste(x.slot) && !!x.document_id, `${x.slot}: only the poor photo is asked for again`);
  noFaults(c);
});

test("the application went on without the new photo, and the refusal shows at once", { timeout: 60_000 }, async () => {
  await c.sees("Your documents are in, but your application does not meet one of the scheme's rules.");
  assert.equal((await c.api("GET", `/applications/${chitra.app}`)).body.current_stage, "DEFECTIVE");
});

test("the student sees the rule, both values and what to do; no officer is blamed", async () => {
  for (const path of ["/dashboard", `/applications/${chitra.app}`, `/deficiencies?app=${chitra.app}`]) {
    await c.goto(path);
    const text = await c.sees(/family income on record is/);
    assert.match(text, /₹9,00,000/, path);
    assert.match(text, LIMIT, path);
    assert.match(text, /No officer has refused your application/, path);
    assert.match(text, /contact your institute's helpdesk/, path);
    assert.doesNotMatch(text, /An officer returned|officer asked for a correction/, path);
  }
  noFaults(c);
});

test("sending it again unchanged is refused again, and says so", async () => {
  await c.button(/Submit corrections/).click();
  await c.sees(/still does not meet the scheme's rules/);
  assert.doesNotMatch(await c.text(), /went back to/);
  assert.equal((await c.api("GET", `/applications/${chitra.app}`)).body.current_stage, "DEFECTIVE");
  noFaults(c);
});

test("the officer sees the rule and the limit, not the student's income", async () => {
  const o = await officer(browser, "ino.jh-gum-01");
  await o.goto(`/applications/${chitra.app}`);
  const text = await o.sees(/Returned by the automatic check, not by an officer/);
  assert.match(text, LIMIT);
  const seen = await o.api("GET", `/applications/${chitra.app}/deficiencies`);
  assert.deepEqual(seen.body.gate_refusal.rules.map((r) => [r.field, r.yours]), [["family_income_annual", null]]);
  noFaults(o);
});

test("a refused answer from the form is still refused when sent again", { timeout: 90_000 }, async () => {
  d = await apply(dev, { course_year: 1, declared: { enrolled_course_duration_years: 3, education_level: "Class IX" } });
  await Promise.all((await slotsOf(d, dev)).filter((x) => !x.optional).map((x) => send(d, dev, x.slot)));
  // Opened while the scans still run: the page follows them to the end.
  await d.goto(`/documents?app=${dev.app}`);
  await d.main().getByText("Your documents are in, but your application does not meet one of the scheme's rules.").waitFor({ timeout: 60_000 });
  await d.goto(`/applications/${dev.app}`);
  const text = await d.sees(/did not pass the automatic check/);
  assert.match(text, /You gave your education level as "Class IX"\. This scheme is for: /);
  assert.match(text, /withdraw this application/);
  // Without the answers from the form the rule could not be decided, and an officer would have got it.
  const again = await d.api("POST", `/applications/${dev.app}/resubmit`, {});
  assert.equal(again.body.application.current_stage, "DEFECTIVE");
  noFaults(d);
});
