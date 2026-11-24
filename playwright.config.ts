import { defineConfig, devices } from "@playwright/test";
import { E2E_ADMIN_URL, E2E_APP_URL, E2E_PORT, E2E_URL } from "./e2e/env";

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  // All specs share one database and state (e.g. quota), so they run sequentially with no retries:
  // repeating a test that already changed data would give misleading results.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: E2E_URL,
    locale: "id-ID",
    timezoneId: "Asia/Jakarta",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    // Real phone viewport (Pixel 7 emulation): the brief requires the student pages to be comfortable on a phone.
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /pay-enrollment\.spec\.ts/ },
  ],
  webServer: {
    // Production build into its own folder, then start on a dedicated port.
    command: `npm run build && npx next start -p ${E2E_PORT}`,
    url: `${E2E_URL}/login`,
    timeout: 300_000,
    reuseExistingServer: false,
    env: {
      NEXT_DIST_DIR: ".next-e2e",
      DATABASE_URL: E2E_APP_URL,
      DATABASE_ADMIN_URL: E2E_ADMIN_URL,
      APP_URL: E2E_URL,
      MOCK_GATEWAY_ENABLED: "true",
      SHOW_DEMO_ACCOUNTS: "true",
    },
  },
});
