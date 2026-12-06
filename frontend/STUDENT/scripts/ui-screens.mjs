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
