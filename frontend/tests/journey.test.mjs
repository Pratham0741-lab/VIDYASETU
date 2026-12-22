// The whole road: register, consent, apply, upload, three officer checks, selection, merit list, result.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before } from "node:test";
import { STUDENT, chain, documentFor, launch, noFaults, officer, signIn, visitor } from "./support.mjs";

const tag = randomBytes(3).toString("hex");
const letters = (s) => s.replace(/\d/g, (d) => "ghijklmnop"[d]);
/** Two invented applicants: one through the screens, one through the same api calls. */
const invent = (n, first) => ({
  id: `T${n}-${tag}`,
  email: `e2e.${tag}.${n}@example.org`,
  password: `E2e-${randomBytes(9).toString("hex")}`,
  first,
  last: `Test${letters(tag)}`,
  income: 120000 + n * 1000,
  caste: `JH-ST-E2E-${tag}-${n}`,
  account: String(70000000000 + Math.floor(Math.random() * 9e9) + n),
  district: "Gumla",
  code: "JH-GUM-01",
  institution: "",
  year: "",
});
const asha = invent(1, "Asha");
const biru = invent(2, "Biru");
const SCHEME = "POST_MATRIC";
const REASON = "The admission letter names a course this scheme does not cover.";

const test = chain();
let browser, a, b, institute, ministry, committee, list;
before(async () => void (browser = await launch()));
after(() => browser.close());

test("a student registers and gives consent", async () => {
  a = await visitor(browser, STUDENT);
  await a.goto("/register");
  await a.english();
  const box = (label) => a.main().getByLabel(label);
  await box(/^First name/).fill(asha.first);
  await box(/^Last name/).fill(asha.last);
  await box(/^E-mail/).fill(asha.email);
  await a.main().locator("input[type=password]").fill(asha.password);
  await box(/^Gender/).selectOption("FEMALE");
  await box(/^Date of birth/).fill("2005-03-14");
  await box(/^State of domicile/).selectOption("Jharkhand");
  await box(/^District of domicile/).selectOption(asha.district);
  await box(/^Annual family income/).fill(String(asha.income));
  await box(/^ST certificate number/).fill(asha.caste);
  await a.page.fill("#reg-ifsc", "SBIN0001234");
  await a.page.fill("#reg-account", asha.account);
  await a.main().locator("form button[type=submit]").click();
  await a.page.waitForURL(/\/consent/);

  assert.ok(await a.button(/Continue to application/).isDisabled(), "no applying before consent");
  await a.button("I agree").first().waitFor();
  for (let left = await a.button("I agree").count(); left > 0; left--) {
    await a.button("I agree").first().click();
    await a.page.waitForFunction((n) => [...document.querySelectorAll("main button")].filter((x) => x.textContent.trim() === "I agree").length === n, left - 1);
  }
  await a.button(/Continue to application/).click();
  await a.page.waitForURL(/\/apply/);
});

test("the four-step form is filled in and sent once", async () => {
  await a.goto("/apply?new=1");
  const next = a.main().locator("form.s2-step button.vs-btn-primary").last();
  await a.button(/Post-Matric/).first().click();
  await a.sees(/Step 1 of 4/i);
  await next.click();
  await a.page.selectOption("#st", "Jharkhand");
  await a.page.selectOption("#di", asha.district);
  await next.click();
  assert.equal(await a.page.locator("#in").getAttribute("aria-invalid"), "true", "an unfinished step is not passed");
  await a.page.selectOption("#in", asha.code);
  asha.institution = biru.institution = (await a.page.locator("#in option:checked").innerText()).trim();
  asha.year = biru.year = await a.page.locator("#ay").inputValue();
  await a.page.fill("#cn", "B.A. History");
  await a.page.fill("#cy", "1");
  await a.page.selectOption("#ho", "no");
  for (const q of await a.page.locator("[id^=q-]").all()) {
    if ((await q.evaluate((e) => e.tagName)) === "SELECT") await q.selectOption({ index: 1 });
    else await q.fill("3");
  }
  await next.click();
  await a.sees(/Step 3 of 4/i);
  assert.match(await a.text(), /Income Certificate/i);
  await next.click();
  await a.sees(/Step 4 of 4/i);
  assert.ok((await a.text()).includes(asha.institution), "the review shows the institution");
  assert.ok(await next.isDisabled(), "not without the declaration");
  await a.page.check("#decl");
  await next.click();
  const sent = await a.confirm();
  assert.equal(sent.filter((x) => /submit/.test(x.path)).length, 1, "sent once");
  await a.page.waitForURL(/app=/);
  asha.app = new URL(a.page.url()).searchParams.get("app");
  asha.no = (await a.sees(/VS-\d{4}-\d\d-/)).match(/VS-\d{4}-\d\d-[0-9A-F]+/)[0];
});

test("documents are uploaded, a doubtful one is explained and replaced, and the application moves on", { timeout: 180_000 }, async () => {
  const rows = a.main().locator("li.s2-doc");
  await rows.first().waitFor();
  const required = [];
  for (const row of await rows.all()) if (!/optional/i.test(await row.innerText())) required.push(await row.locator(".s2-doc-title").innerText());
  assert.ok(required.length >= 6, "the scheme's checklist is shown");
  const slots = (await a.api("GET", `/applications/${asha.app}/documents`)).body.slots;
  const upload = async (title, who) => {
    const row = rows.filter({ has: a.page.locator(".s2-doc-title", { hasText: title }) }).first();
    const at = (await rows.all()).length && (await row.evaluate((e) => [...e.parentElement.children].indexOf(e)));
    const slot = slots.filter((s) => !/^(income_certificate|caste_certificate|marksheet)$/.test(s.slot))[at]?.slot ?? title;
    await row.locator("input[type=file]").setInputFiles({ name: "document.png", mimeType: "image/png", buffer: documentFor(slot, who) });
    await a.page.waitForFunction(([i]) => { const li = document.querySelectorAll("main li.s2-doc")[i]; return li && !li.querySelector("[aria-busy=true]") && !/is-(scanning|missing)/.test(li.className); }, [at], { timeout: 60_000 });
    return row;
  };
  const income = required.find((x) => /income/i.test(x));
  const bad = await upload(income, { ...asha, income: 900000 });
  assert.match(await bad.getAttribute("class"), /is-received_flagged/, "an income over the limit goes to an officer, it is not refused");
  assert.ok((await bad.locator(".s2-doc-notes li").count()) > 0, "and the reason is written out");
  for (const title of required) await upload(title, asha);
  assert.match(await bad.getAttribute("class"), /is-verified/, "the right certificate replaces it");
  await a.page.reload();
  await a.page.waitForURL(new RegExp(`/documents\\?app=${asha.app}`));
  await a.goto(`/applications/${asha.app}`);
  await a.sees(asha.no);
  assert.equal((await a.api("GET", `/applications/${asha.app}`)).body.current_stage, "INO_VERIFIED");
  noFaults(a);
});

test("a second student applies (same calls, no screens)", { timeout: 180_000 }, async () => {
  const v = await visitor(browser, STUDENT);
  const reg = await v.api("POST", "/auth/register", {
    email: biru.email, password: biru.password, first_name: biru.first, last_name: biru.last, category: "ST", gender: "MALE", dob: "2005-08-02",
    domicile_state: "Jharkhand", domicile_district: biru.district, caste_cert_number: biru.caste, annual_income: `${biru.income}.00`, bank_account: `SBIN0001234:${biru.account}`, preferred_language: "en",
  });
  assert.equal(reg.status, 201, JSON.stringify(reg.body));
  b = await signIn(browser, STUDENT, biru.email, biru.password);
  const c = (await b.api("GET", "/applicants/me/consents")).body;
  for (const p of c.purposes) await b.api("POST", "/applicants/me/consents", { purpose: p.purpose, status: "GIVEN", notice_version: c.notice_version, language: c.language });
  const mine = (await a.api("GET", `/applications/${asha.app}`)).body;
  const app = await b.api("POST", "/applications", {
    scheme_version_id: mine.scheme_version_id, academic_year: biru.year, institution_code: biru.code, institution_name: biru.institution,
    course_name: "B.A. History", course_year: 1, is_hosteller: false, declared: mine.declared ?? { enrolled_course_duration_years: 3 },
  });
  assert.equal(app.status, 201, JSON.stringify(app.body));
  const made = app.body.application ?? app.body;
  Object.assign(biru, { app: made.id, no: made.application_no });
  const docs = `/applications/${biru.app}/documents`;
  await Promise.all((await b.api("GET", docs)).body.slots.filter((s) => !s.optional && !/if applicable/.test(s.slot)).map(async ({ slot }) => {
    const form = new FormData();
    form.append("document_type", slot);
    form.append("file", new Blob([documentFor(slot, biru)], { type: "image/png" }), "document.png");
    const r = await b.api("POST", docs, form);
    assert.ok(r.status < 300, `${slot}: ${JSON.stringify(r.body)}`);
  }));
  // The student's page notices when everything is read, and moves the application on.
  await b.goto(`/apply?app=${biru.app}`);
  for (let i = 0; i < 45; i++) {
    const d = (await b.api("GET", docs)).body;
    if (d.current_stage !== "SUBMITTED") break;
    if (d.readiness.ready) await b.api("POST", `/applications/${biru.app}/documents/complete`);
    await new Promise((r) => setTimeout(r, 1000));
  }
  assert.equal((await b.api("GET", `/applications/${biru.app}`)).body.current_stage, "INO_VERIFIED");
});

test("institute, district and state officers verify in turn", { timeout: 120_000 }, async () => {
  for (const key of ["ino.jh-gum-01", "dno.gumla", "sno.jharkhand"]) {
    const o = await officer(browser, key);
    institute ??= o;
    await o.goto(`/applications/${asha.app}`);
    await o.sees(asha.no);
    await o.button(/^Verify$/).click();
    const asked = (await o.dialog().locator("textarea").count()) > 0;
    const w = await o.confirm(asked ? { reason: "Checked the answers against the documents." } : {});
    assert.deepEqual(w.filter((x) => /verify/.test(x.path)).map((x) => x.status), [200], `${key}: verified once`);
    await o.sees(/Verified\. Now:/);
    const r = await o.api("POST", `/applications/${biru.app}/verify`, { remarks: "Checked the answers against the documents.", eligibility_review_confirmed: true });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    noFaults(o);
  }
  assert.equal((await a.api("GET", `/applications/${asha.app}`)).body.current_stage, "MINISTRY_APPROVED");
});

test("the Ministry previews and runs the selection once", async () => {
  ministry = await officer(browser, "ministry");
  await ministry.goto(`/awards?scheme=${SCHEME}&year=${asha.year}`);
  const run = ministry.main().locator("section.o3-step").getByRole("button", { name: "Run selection" });
  assert.ok(await run.isDisabled(), "not before a preview");
  await ministry.button("Preview the result").click();
  await run.click();
  const w = await ministry.confirm();
  assert.equal(w.filter((x) => /run-selection/.test(x.path)).length, 1, "run once");
  await ministry.sees("Selection has been run");
  noFaults(ministry);
});

test("the committee excludes one student with a reason; the list is published as final", { timeout: 120_000 }, async () => {
  committee = await officer(browser, "committee.jharkhand");
  const lists = (await committee.api("GET", `/selection-lists?academic_year=${asha.year}`)).body.lists;
  list = lists.find((l) => l.scheme_code === SCHEME);
  const open = (who) => who.goto(`/selection?list=${list.id}`);
  for (const p of [committee, ministry]) p.page.on("dialog", (d) => d.accept());

  await open(committee);
  const row = (who, no) => who.main().locator("table.ranking-table tbody tr", { hasText: no });
  await row(committee, biru.no).getByRole("button").click();
  const panel = committee.main().locator(".committee-module");
  await panel.locator("select").nth(1).selectOption("EXCLUDE");
  assert.ok(await committee.button("Record override").isDisabled(), "a reason is required");
  await panel.getByLabel(/Reason for the override/).fill(REASON);
  await committee.button("Record override").click();
  await row(committee, biru.no).getByText(REASON).waitFor();
  await committee.button("Approve the provisional list").click();
  await committee.sees("Approval recorded.");

  await open(ministry);
  await ministry.button("Publish provisional list").click();
  await ministry.sees("Provisional list published.");
  await open(committee);
  await committee.main().getByLabel(/Reason for closing early/).fill("Both students agreed; nothing is open.");
  await committee.button("Close the objection window early").click();
  await committee.sees("Objection window closed.");
  await open(ministry);
  await ministry.button("Publish the final list").click();
  await row(ministry, biru.no).getByText("Not selected").first().waitFor();
  assert.match(await row(ministry, biru.no).innerText(), new RegExp(REASON), "the reason stays on the final list");
  noFaults(committee, ministry);
});

test("each student sees their own result", async () => {
  await a.goto(`/result?app=${asha.app}`);
  assert.match(await a.main().locator("h1").innerText(), /selected/i);
  assert.doesNotMatch(await a.main().locator("h1").innerText(), /not/i);
  await b.goto(`/result?app=${biru.app}`);
  assert.match(await b.main().locator("h1").innerText(), /not selected/i);
  assert.equal((await b.api("GET", `/applications/${asha.app}`)).status, 404, "never another student's application");
});

test("a scheme the State pays offers no payment button", async () => {
  await ministry.goto(`/awards?scheme=${SCHEME}&year=${asha.year}&step=2`);
  await ministry.button(/^Sanction \d+ students/).click();
  await ministry.confirm((await ministry.dialog().locator("textarea").count()) ? { reason: "The final list is published." } : {});
  await ministry.goto(`/awards?scheme=${SCHEME}&year=${asha.year}&step=3`);
  await ministry.sees("Paid by the State through DBT");
  assert.equal(await ministry.button(/^Start \d+ payments/).count(), 0);
  noFaults(ministry, a, b, institute);
});
