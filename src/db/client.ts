import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

/**
 * Klien APLIKASI. Terhubung sebagai peran `portal_app` (bukan superuser, tanpa
 * BYPASSRLS) sehingga Row-Level Security berlaku. Semua akses data tenant HARUS
 * lewat withTenant() (src/db/tenant.ts). Klien pemilik ada di ./admin dan tidak
 * boleh dipakai di src/app, src/server, atau src/lib (dijaga oleh ESLint).
 */
const globalForDb = globalThis as unknown as { pgPool?: Pool };

export const pool =
  globalForDb.pgPool ??
  new Pool({ connectionString: process.env.DATABASE_URL, max: 10 });

if (process.env.NODE_ENV !== "production") globalForDb.pgPool = pool;

export const db = drizzle(pool, { schema });

export type Db = typeof db;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
