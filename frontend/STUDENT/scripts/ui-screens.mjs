// Screenshots + axe for the student portal's redesigned screens.
//   pnpm ui:screens stage1     (dev server on 5173 must be running)
import { runScreens } from "../../shared/ui-screens.mjs";

const stage = process.argv[2] || "stage1";
const applicant = "a01.kusum.beck.demo@example.org";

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
};

if (!STAGES[stage]) throw new Error(`Unknown stage ${stage}`);
await runScreens({ baseUrl: process.env.STUDENT_URL || "http://localhost:5173", stage, screens: STAGES[stage] });
