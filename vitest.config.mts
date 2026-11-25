import path from "node:path";
import "dotenv/config";
import { defineConfig } from "vitest/config";

const testDb =
  process.env.TEST_DATABASE_URL ??
  "postgres://postgres:postgres@localhost:5432/sevima_test";

const appPassword = process.env.APP_DB_PASSWORD;
if (!appPassword) {
  throw new Error("APP_DB_PASSWORD belum diatur. Jalankan `npm run setup:env`.");
}

// The application runs as the portal_app role (subject to RLS); test fixtures and inspection use
// the owner URL. Both point at the *test* database, never the development database.
const appUrl = new URL(testDb);
appUrl.username = "portal_app";
appUrl.password = appPassword;

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    globalSetup: ["./tests/global-setup.ts"],
    // All tests share one real Postgres database, so they run sequentially.
    fileParallelism: false,
    env: {
      DATABASE_URL: appUrl.toString(),
      DATABASE_ADMIN_URL: testDb,
      TEST_DATABASE_URL: testDb,
      APP_DB_PASSWORD: appPassword,
    },
    testTimeout: 20000,
  },
});
