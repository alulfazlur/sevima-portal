import { Pool } from "pg";
import { runMigrations } from "../src/db/setup";

export default async function setup() {
  const url = process.env.TEST_DATABASE_URL!;
  // Pengaman: test menjalankan TRUNCATE, jadi hanya boleh ke database "*test*".
  if (!/\/[^/]*test[^/]*$/i.test(url.split("?")[0])) {
    throw new Error("TEST_DATABASE_URL harus menunjuk ke database dengan kata 'test'.");
  }
  const pool = new Pool({ connectionString: url });
  // Migrasi + kebijakan RLS + peran portal_app (login dengan APP_DB_PASSWORD).
  await runMigrations(pool);
  await pool.end();
}
