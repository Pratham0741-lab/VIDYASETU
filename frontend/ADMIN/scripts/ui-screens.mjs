// Screenshots + axe for the officer portal's redesigned screens.
//   pnpm ui:screens stage1     (dev server on 5174 must be running)
import { runScreens } from "../../shared/ui-screens.mjs";

const stage = process.argv[2] || "stage1";

const STAGES = {
  stage1: [
    { name: "officer-login", path: "/login" },
    { name: "officer-login-hindi", path: "/login", lang: "hi" },
    { name: "shell-institute-officer", path: "/scrutiny", as: "ino.jharkhand.demo@example.org" },
    { name: "shell-ministry", path: "/scrutiny", as: "ministry.demo@example.org" },
    { name: "shell-auditor", path: "/audit", as: "auditor.jharkhand.demo@example.org" },
  ],
};

if (!STAGES[stage]) throw new Error(`Unknown stage ${stage}`);
await runScreens({ baseUrl: process.env.ADMIN_URL || "http://localhost:5174", stage, screens: STAGES[stage] });
