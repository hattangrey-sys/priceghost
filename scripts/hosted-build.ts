/** The build on Vercel and Render: check the settings, bring the database up to date, then build. */
import { spawnSync } from "node:child_process";
import { setupProblems } from "./setup-check";

const problems = setupProblems(process.env);
if (problems.length) {
  console.error(`\nPriceGhost can't be deployed yet. In your host's settings, open the environment variables and fix:\n\n${problems.map((p) => `  - ${p}`).join("\n")}\n\nThen deploy again.\n`);
  process.exit(1);
}
const run = (cmd: string) => { const r = spawnSync(cmd, { stdio: "inherit", shell: true }); if (r.status !== 0) process.exit(r.status ?? 1); };
// A preview of unfinished work must not change the live database.
const e = process.env, live = e.VERCEL ? e.VERCEL_ENV === "production" : e.IS_PULL_REQUEST !== "true";
if (live) run("npm run db:migrate");
else console.log("Not a production build, so the database is left as it is.");
run("npm run build");
