import { Pool } from "pg";
import { runMigrations } from "../src/db/setup";

export default async function setup() {
  const url = process.env.TEST_DATABASE_URL!;
  // Safeguard: tests run TRUNCATE, so only a "*test*" database is allowed.
  if (!/\/[^/]*test[^/]*$/i.test(url.split("?")[0])) {
    throw new Error("TEST_DATABASE_URL harus menunjuk ke database dengan kata 'test'.");
  }
  const pool = new Pool({ connectionString: url });
  // Migrations + RLS policies + the portal_app role (login with APP_DB_PASSWORD).
  await runMigrations(pool);
  await pool.end();
}
