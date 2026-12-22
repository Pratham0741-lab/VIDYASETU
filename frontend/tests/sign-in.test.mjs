import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { ADMIN, STUDENT, demo, launch, noFaults, officer, student, visitor } from "./support.mjs";

let browser;
before(async () => void (browser = await launch()));
after(() => browser.close());

test("a wrong password is refused, in words, on both portals", async () => {
  for (const [base, id, key] of [[STUDENT, "login", "a05.nobody"], [ADMIN, "olog", "nobody"]]) {
    const v = await visitor(browser, base);
    await v.goto("/login");
    await v.english();
    await v.page.fill(`#${id}-email`, demo(key));
    await v.page.fill(`#${id}-password`, "not-the-password-1");
    await v.page.locator("main form button[type=submit]").first().click();
    await v.page.locator("main [role=alert]").first().waitFor();
    assert.match(v.page.url(), /\/login/);
    noFaults(v);
  }
});

test("signed-in pages send a visitor to sign in", async () => {
  for (const [base, path] of [[STUDENT, "/dashboard"], [ADMIN, "/applications"]]) {
    const v = await visitor(browser, base);
    await v.goto(path);
    await v.page.waitForURL(/\/login/);
  }
});

test("a student signs in and signs out", async () => {
  const s = await student(browser, "a01.kusum.beck");
  await s.goto("/dashboard");
  await s.sees(/VS-2025-26-/);
  await s.page.getByRole("button", { name: "Sign out" }).first().click();
  await s.goto("/dashboard");
  await s.page.waitForURL(/\/login/);
  noFaults(s);
});

test("an officer signs in, sees only their own work and signs out", async () => {
  const o = await officer(browser, "ino.jh-gum-01");
  await o.goto("/applications");
  await o.sees(/VS-20\d\d-\d\d-/);
  assert.equal((await o.api("GET", "/admin/officers")).status === 200, false, "an institute officer may not list officers");
  await o.goto("/audit");
  assert.doesNotMatch(await o.text(), /Verify integrity/);
  await o.goto("/dashboard");
  await o.page.getByRole("button", { name: "Sign out" }).first().click();
  await o.goto("/applications");
  await o.page.waitForURL(/\/login/);
  noFaults(o);
});

test("a student account cannot open the officer portal", async () => {
  const v = await visitor(browser, ADMIN);
  await v.goto("/login");
  await v.page.fill("#olog-email", demo("a03.lochan.jojo"));
  await v.page.fill("#olog-password", process.env.DEMO_PASSWORD);
  await v.page.locator("main form button[type=submit]").first().click();
  await v.page.locator("main [role=alert]").first().waitFor();
  assert.match(v.page.url(), /\/login/);
});
