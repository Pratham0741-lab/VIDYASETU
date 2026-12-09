// Screenshots + axe for the student portal's redesigned screens.
//   pnpm ui:screens stage1     (dev server on 5173 must be running)
import { runScreens } from "../../shared/ui-screens.mjs";

const stage = process.argv[2] || "stage1";
const applicant = "a01.kusum.beck.demo@example.org";
const RETURNED = "a20.neha.mahli.demo@example.org";
const REJECTED = "a19.somnath.mahli.demo@example.org";

const STAGES = {
  stage1: [
    { name: "home", path: "/" },
    { name: "home-hindi", path: "/", lang: "hi" },
    { name: "schemes", path: "/schemes" },
    { name: "eligibility", path: "/eligibility" },
    {
      name: "eligibility-result",
      path: "/eligibility",
      before: async (page) => {
        await page.click('button[type="submit"]');
        await page.waitForTimeout(1500);
      },
    },
    { name: "track", path: "/track" },
    // Demo application numbers are random per build: pass them in, e.g.
    // TRACK_NO=VS-2025-26-... TRACK_NO_RETURNED=VS-2025-26-... pnpm ui:screens stage1
    ...[
      ["track-result", process.env.TRACK_NO],
      ["track-returned", process.env.TRACK_NO_RETURNED],
      ["track-not-found", process.env.TRACK_NO ? "VS-2025-26-0000000000" : undefined],
    ]
      .filter(([, no]) => no)
      .map(([name, no]) => ({
        name,
        path: "/track",
        before: async (page) => {
          await page.fill("#track-no", no);
          await page.click('button[type="submit"]');
          await page.waitForLoadState("networkidle");
          await page.waitForTimeout(500);
        },
      })),
    { name: "faqs", path: "/faqs" },
    { name: "about", path: "/about" },
    { name: "grievance-info", path: "/grievance" },
    { name: "accessibility", path: "/accessibility" },
    { name: "ui-kit", path: "/ui-kit" },
    { name: "signed-in-shell", path: "/dashboard", as: applicant },
  ],
  stage2: [
    { name: "hub", path: "/students" },
    { name: "login", path: "/login" },
    { name: "my-applications", path: "/dashboard", as: applicant },
    { name: "status-approved", path: "/dashboard", as: applicant, before: openFirstStatus },
    { name: "hub-hindi", path: "/students", lang: "hi" },
    { name: "my-applications-returned", path: "/dashboard", as: RETURNED },
    { name: "status-returned", path: "/dashboard", as: RETURNED, before: openFirstStatus },
    { name: "status-rejected", path: "/dashboard", as: REJECTED, before: openFirstStatus },
    {
      name: "status-withdraw-confirm",
      path: "/dashboard",
      as: RETURNED,
      before: async (page) => {
        await openFirstStatus(page);
        await page.getByRole("button", { name: /withdraw application/i }).click();
        await page.waitForTimeout(400);
      },
    },
    // The withdrawn example is a throwaway account from the backend proof
    // script: WITHDRAWN_EMAIL=... WITHDRAWN_PASSWORD=... pnpm ui:screens stage2
    ...(process.env.WITHDRAWN_EMAIL && process.env.WITHDRAWN_PASSWORD
      ? [
          {
            name: "status-withdrawn",
            path: "/login",
            before: async (page) => {
              await page.fill('input[type="email"]', process.env.WITHDRAWN_EMAIL);
              await page.fill('input[type="password"]', process.env.WITHDRAWN_PASSWORD);
              await page.click('button[type="submit"]');
              await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20000 });
              await page.waitForLoadState("networkidle");
              await openFirstStatus(page);
            },
          },
        ]
      : []),
    { name: "apply-choose", path: "/apply?new=1", as: applicant, before: settle },
    { name: "apply-step1", path: "/apply?new=1", as: applicant, before: async (p) => (await chooseFirstScheme(p), await settle(p)) },
    {
      name: "apply-step2",
      path: "/apply?new=1",
      as: applicant,
      before: async (p) => {
        await chooseFirstScheme(p);
        await p.locator("form.s2-step button[type=submit]").click();
        await settle(p);
      },
    },
    { name: "documents", path: "/documents", as: RETURNED, before: settle },
    { name: "profile", path: "/profile", as: applicant },
    { name: "grievances", path: "/grievances", as: applicant, before: settle },
  ],
  stage4: [
    { name: "guide-schemes", path: "/schemes", before: settle },
    { name: "guide-eligibility", path: "/eligibility", before: settle },
    { name: "guide-track", path: "/track", before: settle },
    { name: "guide-my-applications", path: "/dashboard", as: RETURNED, before: settle },
    { name: "guide-status-returned", path: "/dashboard", as: RETURNED, before: openFirstStatus },
    { name: "guide-apply-step1", path: "/apply?new=1", as: applicant, before: async (p) => (await chooseFirstScheme(p), await settle(p)) },
    { name: "guide-documents", path: "/documents", as: RETURNED, before: settle },
  ],
  stage5: [
    { name: "scheme-list", path: "/schemes", before: settle },
    { name: "scheme-detail-nfst", path: "/schemes/NFST", before: settle },
    { name: "deficiencies-returned", path: "/deficiencies", as: RETURNED, before: settle },
  ],
};

async function settle(page) {
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(700);
}
async function openFirstStatus(page) {
  await page.waitForLoadState("networkidle");
  await page.locator('a[href^="/applications/"]').first().click();
  await settle(page);
}
async function chooseFirstScheme(page) {
  await settle(page);
  await page.locator(".s2-scheme button.vs-btn-primary").first().click();
  await page.waitForTimeout(400);
}

if (!STAGES[stage]) throw new Error(`Unknown stage ${stage}`);
await runScreens({ baseUrl: process.env.STUDENT_URL || "http://localhost:5173", stage, screens: STAGES[stage] });
