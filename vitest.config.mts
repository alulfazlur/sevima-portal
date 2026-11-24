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

// Aplikasi berjalan sebagai peran portal_app (tunduk RLS); fixture dan inspeksi test memakai
// URL pemilik. Keduanya menunjuk database *test*, tidak pernah database development.
const appUrl = new URL(testDb);
appUrl.username = "portal_app";
appUrl.password = appPassword;

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    globalSetup: ["./tests/global-setup.ts"],
    // Semua test memakai satu database Postgres sungguhan, jadi berjalan berurutan.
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
