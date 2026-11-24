import { execFileSync } from "node:child_process";
import { Pool } from "pg";
import { runMigrations } from "../src/db/setup";
import { E2E_ADMIN_URL, E2E_DB, E2E_SERVER_URL } from "./env";

/** Menyiapkan database e2e yang bersih: buat bila belum ada, migrasi (+RLS), lalu seed ulang. */
export default async function globalSetup() {
  const server = new Pool({ connectionString: E2E_SERVER_URL });
  const existing = await server.query("select 1 from pg_database where datname = $1", [E2E_DB]);
  if (existing.rowCount === 0) await server.query(`CREATE DATABASE ${E2E_DB}`);
  await server.end();

  const pool = new Pool({ connectionString: E2E_ADMIN_URL });
  await runMigrations(pool);
  await pool.end();

  execFileSync("npx", ["tsx", "src/db/seed.ts", "--reset"], {
    env: { ...process.env, DATABASE_ADMIN_URL: E2E_ADMIN_URL },
    stdio: "inherit",
  });
}
