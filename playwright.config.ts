import { defineConfig, devices } from "@playwright/test";
import { E2E_ADMIN_URL, E2E_APP_URL, E2E_PORT, E2E_URL } from "./e2e/env";

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  // Semua spec memakai satu database dan state bersama (mis. kuota), jadi berurutan dan tanpa retry:
  // mengulang test yang sudah mengubah data akan menghasilkan hasil yang menyesatkan.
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
    // Viewport ponsel sungguhan (emulasi Pixel 7): soal mewajibkan halaman mahasiswa nyaman di ponsel.
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /pay-enrollment\.spec\.ts/ },
  ],
  webServer: {
    // Build produksi ke folder sendiri, lalu start di port khusus.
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
