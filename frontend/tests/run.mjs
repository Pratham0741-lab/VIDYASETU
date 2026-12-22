// Runs the portal tests (Node's own test runner) against a DISPOSABLE copy of the demo.
// See README.md. The tests change data, so this refuses any other stack.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const PROJECT = process.env.E2E_PROJECT ?? "vstest";
const env = {
  ...process.env,
  ADMIN_URL: process.env.ADMIN_URL ?? "http://localhost:5174",
  STUDENT_URL: process.env.STUDENT_URL ?? "http://localhost:5173",
  API_URL: process.env.API_URL ?? "http://localhost:3000/api/v1",
};
const stop = (why) => {
  console.error(`Not started: ${why}\nSee frontend/tests/README.md.`);
  process.exit(2);
};

for (const k of ["ADMIN_URL", "STUDENT_URL", "API_URL"])
  if (!["localhost", "127.0.0.1"].includes(new URL(env[k]).hostname)) stop(`${k} must be on this computer`);
if (!/test/.test(PROJECT)) stop(`E2E_PROJECT "${PROJECT}" must have "test" in its name: the tests change data`);
// The container that really answers on the api port must belong to the disposable project.
const port = new URL(env.API_URL).port || "80";
let owner = "";
try {
  owner = execFileSync("docker", ["ps", "--filter", `publish=${port}`, "--format", '{{.Label "com.docker.compose.project"}}']).toString().trim();
} catch {
  stop("Docker is not running");
}
if (owner !== PROJECT) stop(`port ${port} is served by "${owner || "nothing"}", not by the disposable project "${PROJECT}"`);
const mode = execFileSync("docker", ["exec", `${PROJECT}-api-1`, "printenv", "ML_MODE"]).toString().trim();
if (mode !== "mock") stop(`the copy must run with ML_MODE=mock (it runs "${mode}")`);
for (const k of ["ADMIN_URL", "STUDENT_URL"]) await fetch(env[k]).catch(() => stop(`no portal answers on ${env[k]}`));

if (!env.DEMO_PASSWORD) {
  const file = join(process.env.DEMO_SEED_DIR ?? resolve(HERE, "../../.demo-seed"), "demo.env");
  if (!existsSync(file)) stop("set DEMO_SEED_DIR to the folder that holds demo.env, or set DEMO_PASSWORD");
  env.DEMO_PASSWORD = readFileSync(file, "utf8").match(/^DEMO_PASSWORD=(.*)$/m)?.[1].trim().replace(/^["']|["']$/g, "") ?? stop("demo.env has no DEMO_PASSWORD");
}

// "node run.mjs payments renewals" runs only those files.
const wanted = process.argv.slice(2);
const files = readdirSync(HERE).filter((f) => f.endsWith(".test.mjs") && (!wanted.length || wanted.some((w) => f.startsWith(w))));
if (!files.length) stop(`no test file starts with ${wanted.join(" or ")}`);
// Three files at a time: more would meet the api's sign-in limits.
const r = spawnSync(process.execPath, ["--test", "--test-concurrency=3", "--test-reporter=spec", ...files], { cwd: HERE, env, stdio: "inherit" });
process.exit(r.status ?? 1);
