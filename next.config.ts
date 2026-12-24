import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Nearly every screen shows live or per-user prices, so we render on request
  // and control freshness ourselves (see src/lib/sources/policy.ts).
  distDir: process.env.NEXT_DIST_DIR || ".next",
  poweredByHeader: false,
  serverExternalPackages: ["pg", "web-push"],
  turbopack: {
    rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } },
  },
};

export default nextConfig;
