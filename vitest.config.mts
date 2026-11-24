import path from "node:path";
import "dotenv/config";
import { defineConfig } from "vitest/config";

const testDb =
  process.env.TEST_DATABASE_URL ??
  "postgres://postgres:postgres@localhost:5432/sevima_test";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    globalSetup: ["./tests/global-setup.ts"],
    // Semua test memakai satu database Postgres sungguhan, jadi berjalan berurutan.
    fileParallelism: false,
    // Test TIDAK PERNAH menyentuh database development.
    env: { DATABASE_URL: testDb, TEST_DATABASE_URL: testDb },
    testTimeout: 20000,
  },
});
