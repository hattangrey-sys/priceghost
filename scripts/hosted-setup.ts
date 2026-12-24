/** Runs before every build. On Vercel and Render it checks the settings and brings the database up to date. */
import { spawnSync } from "node:child_process";
import { setupProblems } from "./setup-check";

const e = process.env;
if (e.VERCEL || e.RENDER) {
  const problems = setupProblems(e);
  if (problems.length) {
    console.error(`\nPriceGhost can't be deployed yet. In your host's settings, open the environment variables and fix:\n\n${problems.map((p) => `  - ${p}`).join("\n")}\n\nThen deploy again.\n`);
    if (e.RENDER) console.error("On Render, the easy way is New, then Blueprint: it creates the database and fills all of these in.\n");
    process.exit(1);
  }
  // A preview of unfinished work must not change the live database.
  if (e.VERCEL ? e.VERCEL_ENV === "production" : e.IS_PULL_REQUEST !== "true") {
    const r = spawnSync("npm run db:migrate", { stdio: "inherit", shell: true });
    if (r.status !== 0) process.exit(r.status ?? 1);
  } else console.log("Not a production build, so the database is left as it is.");
}
