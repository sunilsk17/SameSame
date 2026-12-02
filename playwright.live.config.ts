import { defineConfig, devices } from "@playwright/test";

// Checks a deployed copy of the site: LIVE_URL=https://example.github.io/SameSame/ npm run test:live
export default defineConfig({
  testDir: "e2e/live",
  timeout: 90_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never", outputFolder: "playwright-report-live" }]] : "list",
  use: { trace: "retain-on-failure" },
  projects: [{ name: "desktop", use: { ...devices["Desktop Chrome"] } }],
});
