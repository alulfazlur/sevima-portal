import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

/**
 * Klien PEMILIK (superuser/BYPASSRLS): hanya untuk migrasi, seed, dan test.
 * JANGAN diimpor dari kode aplikasi (src/app, src/server, src/lib): klien ini
 * melewati Row-Level Security. Aturan ESLint `no-restricted-imports` menjaganya.
 */
export const adminPool = new Pool({ connectionString: process.env.DATABASE_ADMIN_URL, max: 4 });
export const dbAdmin = drizzle(adminPool, { schema });
