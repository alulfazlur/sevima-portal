import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

export default async function setup() {
  const url = process.env.TEST_DATABASE_URL!;
  // Pengaman: test menjalankan TRUNCATE, jadi hanya boleh ke database "*test*".
  if (!/\/[^/]*test[^/]*$/i.test(url.split("?")[0])) {
    throw new Error("TEST_DATABASE_URL harus menunjuk ke database dengan kata 'test'.");
  }
  const pool = new Pool({ connectionString: url });
  await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
  await pool.end();
}
