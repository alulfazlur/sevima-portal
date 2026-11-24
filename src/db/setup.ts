import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { Pool } from "pg";

/**
 * Menjalankan migrasi (sebagai pemilik) lalu mengaktifkan LOGIN peran aplikasi
 * `portal_app` dengan kata sandi dari APP_DB_PASSWORD. Peran dibuat NOLOGIN oleh
 * migrasi 0001_rls.sql agar kata sandi tidak pernah tertulis di repositori.
 */
export async function jalankanMigrasi(adminPool: Pool, migrationsFolder = "./drizzle") {
  const password = process.env.APP_DB_PASSWORD;
  if (!password || password.length < 16) {
    throw new Error("APP_DB_PASSWORD belum diatur (minimal 16 karakter). Jalankan `npm run setup:env`.");
  }

  await migrate(drizzle(adminPool), { migrationsFolder });

  // ALTER ROLE tidak mendukung parameter; quote_literal() dari Postgres sendiri
  // menjamin pengutipan yang benar.
  const { rows } = await adminPool.query<{ lit: string }>("select quote_literal($1) as lit", [password]);
  await adminPool.query(`ALTER ROLE portal_app WITH LOGIN PASSWORD ${rows[0].lit}`);
}
