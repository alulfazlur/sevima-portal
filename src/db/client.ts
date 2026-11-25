import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

/**
 * APPLICATION client. Connects as the `portal_app` role (not a superuser, no
 * BYPASSRLS) so Row-Level Security applies. ALL tenant data access MUST go
 * through withTenant() (src/db/tenant.ts). The owner client lives in ./admin and must
 * not be used in src/app, src/server, or src/lib (enforced by ESLint).
 */
const globalForDb = globalThis as unknown as { pgPool?: Pool };

export const pool =
  globalForDb.pgPool ??
  new Pool({ connectionString: process.env.DATABASE_URL, max: 10 });

if (process.env.NODE_ENV !== "production") globalForDb.pgPool = pool;

export const db = drizzle(pool, { schema });

export type Db = typeof db;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
