import { sql } from "drizzle-orm";
import type { Pool } from "pg";
import { db, pool, type Tx } from "./client";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let roleCheck: Promise<void> | undefined;

/**
 * Fail-closed: if the application connection turns out to be a superuser or BYPASSRLS, RLS
 * does not apply at all and tenant isolation depends only on filters in code.
 * Better to refuse to run than to silently lose that layer.
 */
export async function assertRoleWithoutBypass(p: Pool): Promise<void> {
  const {
    rows: [r],
  } = await p.query<{ rolsuper: boolean; rolbypassrls: boolean; rolname: string }>(
    "select rolname, rolsuper, rolbypassrls from pg_roles where rolname = current_user",
  );
  if (!r || r.rolsuper || r.rolbypassrls) {
    throw new Error(
      `DATABASE_URL memakai peran "${r?.rolname}" yang melewati Row-Level Security. ` +
        "Gunakan peran portal_app (jalankan `npm run setup:env` lalu `npm run db:migrate`).",
    );
  }
}

/** Checked once per process; on failure it is not cached so a transient error can recover. */
function ensureRlsEffective(): Promise<void> {
  roleCheck ??= assertRoleWithoutBypass(pool).catch((e) => {
    roleCheck = undefined;
    throw e;
  });
  return roleCheck;
}

/**
 * Runs `fn` in a transaction with tenant context. Postgres (RLS) only shows/writes
 * rows of `institutionId`, whatever query is written.
 * The context is transaction-local (set_config(..., true)), so it does not leak into
 * other requests that use the same pooled connection.
 */
export async function withTenant<T>(institutionId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (!UUID_RE.test(institutionId)) throw new Error("institusiId tidak valid.");
  await ensureRlsEffective();
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.institution_id', ${institutionId}, true)`);
    return fn(tx);
  });
}

/* ------------------------------------------------------------------------- */
/* Lookups BEFORE the tenant is known: through narrow SECURITY DEFINER functions */
/* ------------------------------------------------------------------------- */

export type UserLogin = {
  id: string;
  institution_id: string;
  email: string;
  name: string;
  role: "student" | "finance_admin" | "academic_admin" | "operator";
  password_hash: string;
};
export type SessionUser = {
  id: string;
  institution_id: string;
  name: string;
  email: string;
  role: UserLogin["role"];
  institution_name: string;
  institution_code: string;
};
export type WebhookInstitution = { id: string; code: string; name: string; hmac_secret: string };
export type ApiKeyRow = { id: string; institution_id: string; revoked_at: Date | null };

export async function findUserByEmail(email: string): Promise<UserLogin | undefined> {
  const r = await db.execute<UserLogin>(sql`select * from auth_find_user_by_email(${email})`);
  return r.rows[0];
}

export async function findUserById(id: string): Promise<SessionUser | undefined> {
  if (!UUID_RE.test(id)) return undefined;
  const r = await db.execute<SessionUser>(sql`select * from auth_find_user(${id}::uuid)`);
  return r.rows[0];
}

export async function findInstitutionByCode(code: string): Promise<WebhookInstitution | undefined> {
  const r = await db.execute<WebhookInstitution>(sql`select * from auth_find_institution_by_code(${code})`);
  return r.rows[0];
}

export async function findApiKeyByHash(hash: string): Promise<ApiKeyRow | undefined> {
  const r = await db.execute<ApiKeyRow>(sql`select * from auth_find_api_key(${hash})`);
  return r.rows[0];
}

export async function findTakenEmails(emails: string[]): Promise<Set<string>> {
  if (emails.length === 0) return new Set();
  // Drizzle splits a JS array into several parameters, so the array is sent as ONE
  // Postgres array literal ('{"a","b"}') with \ and " escaped.
  const literal = `{${emails.map((e) => `"${e.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`).join(",")}}`;
  const r = await db.execute<{ auth_emails_taken: string }>(
    sql`select * from auth_emails_taken(${literal}::text[])`,
  );
  return new Set(r.rows.map((x) => x.auth_emails_taken));
}
