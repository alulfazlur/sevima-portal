import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { Pool } from "pg";

/**
 * Runs migrations (as the owner), then enables LOGIN for the application role
 * `portal_app` with the password from APP_DB_PASSWORD. The role is created NOLOGIN by
 * migration 0001_rls.sql so the password is never written into the repository.
 */
export async function runMigrations(adminPool: Pool, migrationsFolder = "./drizzle") {
  const password = process.env.APP_DB_PASSWORD;
  if (!password || password.length < 16) {
    throw new Error("APP_DB_PASSWORD belum diatur (minimal 16 karakter). Jalankan `npm run setup:env`.");
  }

  await migrate(drizzle(adminPool), { migrationsFolder });

  // ALTER ROLE does not support parameters; Postgres' own quote_literal()
  // guarantees correct quoting.
  const { rows } = await adminPool.query<{ lit: string }>("select quote_literal($1) as lit", [password]);
  await adminPool.query(`ALTER ROLE portal_app WITH LOGIN PASSWORD ${rows[0].lit}`);
}
