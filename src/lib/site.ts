/**
 * The public address, without a trailing slash. Render and Vercel tell us without any setup.
 * VERCEL_PROJECT_PRODUCTION_URL is the project's own domain, even on preview builds.
 */
export function siteUrl(e: Record<string, string | undefined> = process.env): string {
  const set = e.APP_URL?.trim() || e.RENDER_EXTERNAL_URL;
  return (set || (e.VERCEL_PROJECT_PRODUCTION_URL ? `https://${e.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000")).replace(/\/+$/, "");
}
/** Vercel also gives every build its own address. People open those from the dashboard, so sign-in must accept them. */
export function buildUrls(e: Record<string, string | undefined> = process.env): string[] {
  return [e.VERCEL_URL, e.VERCEL_BRANCH_URL].filter((x): x is string => !!x).map((x) => `https://${x}`);
}
