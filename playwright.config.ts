import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  // Must exceed the sign-in helper's 45s navigation wait (see helpers/auth.ts).
  timeout: 90_000,
  fullyParallel: true,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000",
    trace: "retain-on-failure",
    screenshot: "only-on-failure"
  },
  projects: [
    {
      name: "setup",
      testMatch: /auth\.setup\.ts/,
      // Serial: five parallel logins each trigger an RSC render of a different
      // role home, and the contention pushes the slowest past its nav timeout.
      fullyParallel: false
    },
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["setup"]
    },
    {
      // Self-contained: logs in within each test, no storage-state setup dep.
      name: "chromium-mobile",
      use: { ...devices["Pixel 7"] }
    }
  ],
  webServer: {
    command: "npm run dev",
    url: "http://localhost:3000",
    reuseExistingServer: true,
    // The probe hits "/", so this must cover a cold Turbopack compile of the
    // homepage (~200s on a slow machine), not just dev-server boot (~25s).
    timeout: 300_000
  }
});
