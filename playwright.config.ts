import { defineConfig, devices } from "@playwright/test";

// Run `npm run build` first; the tests use the static export in ./out.
export default defineConfig({
  testDir: "e2e",
  // e2e/live checks a deployed site (npm run test:live), not the local build.
  testIgnore: /live\//,
  timeout: 60_000,
  fullyParallel: true,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: "http://localhost:4173", trace: "retain-on-failure" },
  webServer: { command: "node scripts/serve.mjs out 4173", url: "http://localhost:4173", reuseExistingServer: true },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /mobile\.spec\.ts/ },
  ],
});
