// Screenshots + axe for the officer portal's redesigned screens.
//   pnpm ui:screens stage1     (dev server on 5174 must be running)
import { runScreens } from "../../shared/ui-screens.mjs";

const stage = process.argv[2] || "stage1";
const INO = "ino.jh-gum-01.demo@example.org";
const DNO = "dno.gumla.demo@example.org";
const SNO = "sno.jharkhand.demo@example.org";
const MIN = "ministry.demo@example.org";
const AUD = "auditor.jharkhand.demo@example.org";

const STAGES = {
  stage1: [
    { name: "officer-login", path: "/login" },
    { name: "officer-login-hindi", path: "/login", lang: "hi" },
    { name: "shell-institute-officer", path: "/scrutiny", as: "ino.jharkhand.demo@example.org" },
    { name: "shell-ministry", path: "/scrutiny", as: "ministry.demo@example.org" },
    { name: "shell-auditor", path: "/audit", as: "auditor.jharkhand.demo@example.org" },
  ],
  // Signed-in screens stay in English: a Hindi screen would save Hindi as the officer's language.
  stage3: [
    { name: "dashboard-institute", path: "/dashboard", as: INO },
    { name: "dashboard-district", path: "/dashboard", as: DNO },
    { name: "dashboard-state", path: "/dashboard", as: SNO },
    { name: "dashboard-ministry", path: "/dashboard", as: MIN },
    { name: "applications-state", path: "/applications", as: SNO },
    { name: "applications-filtered", path: "/applications?stage=DEFECTIVE", as: SNO },
    { name: "applications-institute-bulk", path: "/applications?stage=INO_VERIFIED", as: INO, before: tickFirst },
    { name: "application-institute-actions", path: "/applications?stage=INO_VERIFIED", as: INO, before: openFirst },
    {
      name: "application-documents",
      path: "/applications?stage=INO_VERIFIED",
      as: INO,
      before: async (page) => {
        await openFirst(page);
        await page.getByRole("button", { name: /^Documents/ }).click();
        await settle(page);
      },
    },
    {
      name: "application-return-dialog",
      path: "/applications?stage=INO_VERIFIED",
      as: INO,
      before: async (page) => {
        await openFirst(page);
        await page.getByRole("button", { name: "Return for correction" }).click();
        await page.waitForTimeout(400);
      },
    },
    {
      name: "application-held",
      path: "/applications?held=true",
      as: SNO,
      before: async (page) => {
        await openFirst(page);
        await page.getByRole("button", { name: /^Fraud flags/ }).click();
        await settle(page);
      },
    },
    { name: "unassigned-district", path: "/unassigned/district", as: SNO, before: settle },
    { name: "unassigned-institution", path: "/unassigned/institution", as: MIN, before: settle },
  ],
  stage4: [
    { name: "awards-run", path: "/awards?scheme=NFST&year=2025-26", as: MIN, before: settle },
    { name: "awards-merit", path: "/awards?scheme=NFST&year=2025-26&step=1", as: MIN, before: settle },
    { name: "awards-sanction", path: "/awards?scheme=NFST&year=2025-26&step=2", as: MIN, before: settle },
    { name: "awards-payment", path: "/awards?scheme=NFST&year=2025-26&step=3", as: MIN, before: settle },
    { name: "awards-status", path: "/awards?scheme=NFST&year=2025-26&step=4", as: MIN, before: settle },
    { name: "awards-state-dbt", path: "/awards?scheme=POST_MATRIC&year=2025-26&step=3", as: MIN, before: settle },
    { name: "schemes-basics", path: "/studio?scheme=NFST&v=1&step=0", as: MIN, before: settle },
    { name: "schemes-rules", path: "/studio?scheme=NFST&v=1&step=1", as: MIN, before: settle },
    { name: "schemes-documents", path: "/studio?scheme=NFST&v=1&step=2", as: MIN, before: settle },
    { name: "schemes-dates", path: "/studio?scheme=NFST&v=1&step=3", as: MIN, before: settle },
    { name: "reports-district", path: "/reports", as: MIN, before: settle },
    { name: "reports-scheme", path: "/reports?view=scheme", as: MIN, before: settle },
    { name: "reports-amount", path: "/reports?view=amount", as: MIN, before: settle },
    { name: "grievances", path: "/grievances?status=ALL", as: SNO, before: settle },
    { name: "audit-verified", path: "/audit", as: AUD, before: verifyChain },
    { name: "audit-access", path: "/audit/access", as: MIN, before: settle },
    { name: "dashboard-guide-state", path: "/dashboard", as: SNO, before: settle },
  ],
  stage5: [
    { name: "selection-committee", path: "/selection", as: "committee.jharkhand.demo@example.org", before: settle },
    { name: "scrutiny-state", path: "/scrutiny", as: SNO, before: settle },
    { name: "fraud-state", path: "/fraud", as: SNO, before: settle },
    { name: "analytics-state", path: "/analytics", as: SNO, before: settle },
    { name: "access-records", path: "/audit/access", as: MIN, before: settle },
    { name: "audit-verified", path: "/audit", as: AUD, before: verifyChain },
  ],
};

async function settle(page) {
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(600);
}
async function verifyChain(page) {
  await settle(page);
  await page.getByRole("button", { name: "Verify integrity" }).click();
  await page.locator(".o3-verdict").waitFor({ timeout: 60000 });
  await page.waitForTimeout(400);
}
async function openFirst(page) {
  await settle(page);
  await page.locator('a.o3-app-link').first().click();
  await settle(page);
}
async function tickFirst(page) {
  await settle(page);
  await page.locator("input.o3-check").first().check();
  await page.waitForTimeout(200);
}

if (!STAGES[stage]) throw new Error(`Unknown stage ${stage}`);
await runScreens({ baseUrl: process.env.ADMIN_URL || "http://localhost:5174", stage, screens: STAGES[stage] });
