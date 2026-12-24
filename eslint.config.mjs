import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  {
    // Signing in, out or deleting an account reloads on purpose, so no signed-in page survives in the router cache.
    files: ["src/app/(auth)/**", "src/app/(app)/profile/**", "src/app/(app)/settings/**"],
    rules: { "@next/next/no-location-assign-relative-destination": "off" },
  },
  globalIgnores(["test-results/**", "playwright-report/**", 
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
  { files: ["tests/e2e/**"], rules: { "react-hooks/rules-of-hooks": "off" } }, // Playwright fixtures call a function named "use"
]);

export default eslintConfig;
