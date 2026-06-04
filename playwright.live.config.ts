import { defineConfig, devices } from "@playwright/test";

// Live-site config: no local webServer, points at the deployed URL.
// Run: PLAYWRIGHT_BASE_URL=https://tweekart.com npx playwright test _mobile-audit \
//        --config=playwright.live.config.ts --project=chromium-mobile
export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 60_000,
  fullyParallel: true,
  workers: 2,
  reporter: "list",
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? "https://tweekart.com",
    trace: "off",
    screenshot: "off"
  },
  projects: [
    {
      name: "chromium-mobile",
      use: { ...devices["Pixel 7"] }
    }
  ]
});
