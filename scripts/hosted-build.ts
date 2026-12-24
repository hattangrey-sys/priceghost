/** Vercel's build: check the settings, bring the database up to date, then build. */
import { spawnSync } from "node:child_process";
import { setupProblems } from "./setup-check";

const problems = setupProblems(process.env);
if (problems.length) {
  console.error(`\nPriceGhost can't be deployed yet. In Vercel, open Settings, then Environment Variables, and fix:\n\n${problems.map((p) => `  - ${p}`).join("\n")}\n\nThen deploy again.\n`);
  process.exit(1);
}
const run = (cmd: string) => { const r = spawnSync(cmd, { stdio: "inherit", shell: true }); if (r.status !== 0) process.exit(r.status ?? 1); };
// A preview of unfinished work must not change the live database.
if (process.env.VERCEL_ENV === "production") run("npm run db:migrate");
else console.log("Not a production build, so the database is left as it is.");
run("npm run build");
