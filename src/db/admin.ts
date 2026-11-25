import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

/**
 * OWNER client (superuser/BYPASSRLS): only for migrations, seed, and tests.
 * Do NOT import it from application code (src/app, src/server, src/lib): this client
 * bypasses Row-Level Security. The ESLint `no-restricted-imports` rule guards this.
 */
export const adminPool = new Pool({ connectionString: process.env.DATABASE_ADMIN_URL, max: 4 });
export const dbAdmin = drizzle(adminPool, { schema });
