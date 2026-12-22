import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { documentFor, launch, noFaults, officer, student } from "./support.mjs";

let browser;
before(async () => void (browser = await launch()));
after(() => browser.close());

test("an officer sees each document's checks next to the original scan", async () => {
  const o = await officer(browser, "ino.jh-gum-01");
  await o.goto("/applications");
  await o.main().locator('a[href^="/applications/"]').first().click();
  await o.page.getByRole("tab", { name: /Documents/ }).or(o.button(/^Documents/)).first().click();
  await o.button(/View document/).first().click();
  await o.main().getByText("Show the original file").first().click();
  const scan = o.main().locator("img").first();
  await scan.waitFor();
  await o.page.waitForFunction(() => document.querySelector("main img")?.naturalWidth > 0);
  noFaults(o);
});

test("an application on hold for fraud review cannot be verified", async () => {
  const o = await officer(browser, "ino.jh-khu-01");
  await o.goto("/applications?flagged=1");
  const held = (await o.api("GET", "/applications?page_size=100")).body;
  const rows = Array.isArray(held) ? held : (held.applications ?? held.items);
  let app = null;
  for (const r of rows) if ((await o.api("GET", `/applications/${r.id}/fraud-flags`)).body.held) app ??= r;
  assert.ok(app, "the demo has a held application at this institute");
  await o.goto(`/applications/${app.id}`);
  await o.sees(/On hold for fraud review/);
  assert.ok(await o.button("Verify").isDisabled());
  const r = await o.api("POST", `/applications/${app.id}/verify`, { remarks: "Trying to verify a held application." });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, "FRAUD_REVIEW_PENDING");
  noFaults(o);
});

test("an officer returns an application; the student corrects it; the officer verifies", { timeout: 120_000 }, async () => {
  const [o, s] = await Promise.all([officer(browser, "ino.jh-khu-02"), student(browser, "a37.rosalin.kispotta")]);
  await s.goto("/dashboard");
  const no = (await s.sees(/VS-2025-26-/)).match(/VS-2025-26-[0-9A-F]+/)[0];
  const rows = (await s.api("GET", "/applications")).body;
  const app = (Array.isArray(rows) ? rows : rows.applications).find((x) => x.application_no === no);

  await o.goto(`/applications/${app.id}`);
  await o.sees(no);
  await o.button("Return for correction").click();
  const d = o.dialog();
  assert.ok(await o.waitsForReason(), "a reason is required");
  const box = d.locator("label.o3-check-line", { hasText: /fee receipt/i });
  await box.locator("input").check();
  const w = await o.confirm({ reason: "The receipt has no stamp from the college." });
  assert.equal(w.length, 1, "returned once");
  await o.sees(/Returned for correction: \d+ item/);

  // The message names its last day in the title and in the list, both in plain form.
  await s.goto("/dashboard");
  const note = await s.main().locator(".s2-notes > li").first().innerText();
  assert.ok(note.match(/\d+ \w+ 20\d\d/g).length >= 3, "when it was sent, and the last day twice");
  assert.doesNotMatch(note, /\d{4}-\d{2}-\d{2}(?![\w-])/, "no computer dates");

  await s.goto(`/deficiencies?app=${app.id}`);
  await s.sees(/fee receipt/i);
  const submit = s.button(/Submit corrections/);
  assert.ok(await submit.isDisabled(), "nothing to send before a new file");
  const p = (await s.api("GET", "/applicants/me")).body;
  const who = { id: "FEE", first: p.first_name, last: p.last_name };
  const items = (await s.api("GET", `/applications/${app.id}/deficiencies`)).body.deficiencies.find((x) => x.status === "OPEN").items;
  for (let i = 0; i < items.length; i++) {
    await s.main().locator("input[type=file]").nth(i).setInputFiles({ name: "receipt.png", mimeType: "image/png", buffer: documentFor(items[i].document_slot, who) });
    await s.sees(new RegExp(`${i + 1} of ${items.length}`));
  }
  await s.page.waitForFunction(() => [...document.querySelectorAll("main button")].some((b) => /Submit corrections/.test(b.textContent) && !b.disabled));
  for (let i = 0; i < 40; i++) {
    const docs = (await s.api("GET", `/applications/${app.id}/documents`)).body;
    if (!docs.slots.some((x) => x.outcome === "SCANNING")) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  await submit.click();
  await s.main().getByText(/sent back|back with|resubmitted/i).first().waitFor();
  assert.equal((await s.api("GET", `/applications/${app.id}`)).body.current_stage, "INO_VERIFIED");

  await o.goto(`/applications/${app.id}`);
  await o.button("Verify").click();
  await o.confirm((await o.dialog().locator("textarea").count()) ? { reason: "The new receipt carries the college stamp." } : {});
  await o.sees(/Verified\. Now:/);
  noFaults(o, s);
});
