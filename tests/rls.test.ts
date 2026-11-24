import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { adminPool, dbAdmin } from "@/db/admin";
import { db } from "@/db/client";
import {
  findInstitutionByCode,
  findUserByEmail,
  findTakenEmails,
  assertRoleWithoutBypass,
  withTenant,
} from "@/db/tenant";
import { createApiKey } from "@/server/apikeys";
import { enrollInClass } from "@/server/enrollment";
import { processWebhook } from "@/server/webhook";
import {
  seedCampus,
  seedClass,
  seedStudent,
  seedInvoice,
  seedUser,
  resetDb,
} from "./helpers";

const TENANT_TABLES = [
  "users", "students", "semesters", "invoices", "classes",
  "enrollment_periods", "enrollment_items", "api_keys", "webhook_events",
] as const;

/** Two campuses with ALL tables populated (including enrollment_items, api_keys, webhook_events). */
async function twoFullCampuses() {
  const a = await seedCampus("UCD");
  const b = await seedCampus("ITBH");
  const mA = await seedStudent(a.inst.id, "A001");
  const mB = await seedStudent(b.inst.id, "B001");
  await seedInvoice(a.inst.id, mA.student.id, a.sem.id, { number: "UKT-1", status: "paid" });
  await seedInvoice(b.inst.id, mB.student.id, b.sem.id, { number: "UKT-1", status: "paid" });
  const kA = await seedClass(a.inst.id, a.sem.id, { code: "MK-A" });
  const kB = await seedClass(b.inst.id, b.sem.id, { code: "MK-B" });
  await enrollInClass(mA.ctx, kA.id);
  await enrollInClass(mB.ctx, kB.id);
  const opA = await seedUser(a.inst.id, "operator");
  const opB = await seedUser(b.inst.id, "operator");
  await createApiKey(opA, "Mitra A");
  await createApiKey(opB, "Mitra B");
  for (const k of [a, b]) {
    const raw = JSON.stringify({ event_id: `e-${k.inst.code}`, event: "payment.success", institution: k.inst.code, invoice_number: "UKT-1" });
    const { signPayload } = await import("@/server/webhook");
    await processWebhook(raw, signPayload(k.inst.secret, raw));
  }
  return { a, b, mA, mB, kA, kB };
}

const firstCount = (rows: { n: number }[]) => rows[0].n;

/** Drizzle wraps Postgres errors ("Failed query"); the original message is in `cause`. */
async function expectRlsRejection(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    const err = e as { message: string; cause?: { message?: string } };
    expect(err.cause?.message ?? err.message).toMatch(/row-level security/i);
    return;
  }
  throw new Error("Seharusnya ditolak oleh kebijakan RLS, tetapi berhasil.");
}

beforeEach(resetDb);

describe("RLS: role and configuration", () => {
  it("the application runs as portal_app: not a superuser, no BYPASSRLS", async () => {
    const r = await db.execute<{ current_user: string; rolsuper: boolean; rolbypassrls: boolean }>(
      sql`select current_user, rolsuper, rolbypassrls from pg_roles where rolname = current_user`,
    );
    expect(r.rows[0]).toMatchObject({ current_user: "portal_app", rolsuper: false, rolbypassrls: false });
  });

  it("the guard rejects a superuser/BYPASSRLS connection, and accepts portal_app", async () => {
    await expect(assertRoleWithoutBypass(adminPool)).rejects.toThrow(/melewati Row-Level Security/);
    const { pool } = await import("@/db/client");
    await expect(assertRoleWithoutBypass(pool)).resolves.toBeUndefined();
  });

  it("RLS is enabled AND forced (FORCE) on all tenant tables and on institutions", async () => {
    const r = await dbAdmin.execute<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      sql`select relname, relrowsecurity, relforcerowsecurity from pg_class
          where relname in (${sql.join([...TENANT_TABLES, "institutions"].map((t) => sql`${t}`), sql`, `)})`,
    );
    expect(r.rows).toHaveLength(TENANT_TABLES.length + 1);
    for (const row of r.rows) {
      expect(row, row.relname).toMatchObject({ relrowsecurity: true, relforcerowsecurity: true });
    }
  });

  it("the application cannot disable RLS, switch role, change the schema, or TRUNCATE", async () => {
    for (const stmt of [
      "ALTER TABLE invoices DISABLE ROW LEVEL SECURITY",
      "ALTER TABLE invoices NO FORCE ROW LEVEL SECURITY",
      "DROP POLICY tenant_isolation ON invoices",
      "SET ROLE postgres",
      "DROP TABLE invoices",
      "TRUNCATE invoices",
      "ALTER ROLE portal_app BYPASSRLS",
    ]) {
      await expect(db.execute(sql.raw(stmt)), stmt).rejects.toThrow();
    }
  });
});

describe("RLS: fail-closed without tenant context", () => {
  it("without withTenant, ALL tables look empty even though the data exists", async () => {
    await twoFullCampuses();
    for (const t of [...TENANT_TABLES, "institutions"]) {
      const r = await db.execute<{ n: number }>(sql.raw(`select count(*)::int as n from ${t}`));
      expect(firstCount(r.rows), t).toBe(0);
    }
    // Control: the admin client sees the data, so the emptiness comes from RLS, not from the data.
    const admin = await dbAdmin.execute<{ n: number }>(sql`select count(*)::int as n from invoices`);
    expect(firstCount(admin.rows)).toBe(2);
  });

  it("without context, INSERT is rejected by the policy", async () => {
    const { a } = await twoFullCampuses();
    await expectRlsRejection(
      db.execute(sql`insert into classes (institution_id, semester_id, code, course_name, credits, quota, weekday, start_time, end_time)
        values (${a.inst.id}, ${a.sem.id}, 'X', 'X', 3, 10, 'monday', '08:00', '09:00')`),
    );
  });
});

describe("RLS: isolation even when a query FORGETS to filter by institution", () => {
  it("SELECT without WHERE returns only the tenant's own rows, on all tables", async () => {
    const { a } = await twoFullCampuses();
    await withTenant(a.inst.id, async (tx) => {
      for (const t of TENANT_TABLES) {
        const r = await tx.execute<{ institution_id: string }>(
          sql.raw(`select distinct institution_id from ${t}`),
        );
        expect(r.rows.map((x) => x.institution_id), t).toEqual([a.inst.id]);
      }
    });
  });

  it("UPDATE and DELETE without WHERE touch only the tenant's own rows", async () => {
    const { a, b } = await twoFullCampuses();
    await seedClass(a.inst.id, a.sem.id, { code: "A-2" });
    await seedClass(b.inst.id, b.sem.id, { code: "B-2" });

    const upd = await withTenant(a.inst.id, (tx) => tx.execute(sql`update classes set quota = 77`));
    expect(upd.rowCount).toBe(2); // only A's 2 classes
    const del = await withTenant(a.inst.id, (tx) => tx.execute(sql`delete from classes where enrolled_count = 0`));
    expect(del.rowCount).toBe(1);

    const remaining = await dbAdmin.execute<{ institution_id: string; quota: number }>(
      sql`select institution_id, quota from classes order by code`,
    );
    const ownedByB = remaining.rows.filter((r) => r.institution_id === b.inst.id);
    expect(ownedByB).toHaveLength(2);
    expect(ownedByB.every((r) => r.quota !== 77)).toBe(true);
  });

  it("writing a row with ANOTHER tenant's institution_id is rejected", async () => {
    const { a, b } = await twoFullCampuses();
    await expectRlsRejection(
      withTenant(a.inst.id, (tx) =>
        tx.execute(sql`insert into classes (institution_id, semester_id, code, course_name, credits, quota, weekday, start_time, end_time)
          values (${b.inst.id}, ${b.sem.id}, 'CURANG', 'X', 3, 10, 'monday', '08:00', '09:00')`),
      ),
    );
  });

  it("moving a row to another tenant through UPDATE is rejected (WITH CHECK)", async () => {
    const { a, b } = await twoFullCampuses();
    await expect(
      withTenant(a.inst.id, (tx) => tx.execute(sql`update classes set institution_id = ${b.inst.id}`)),
    ).rejects.toThrow();
  });

  it("a tenant cannot read another institution's HMAC secret, and cannot modify institutions", async () => {
    const { a, b } = await twoFullCampuses();
    await withTenant(a.inst.id, async (tx) => {
      const r = await tx.execute<{ code: string; hmac_secret: string }>(sql`select code, hmac_secret from institutions`);
      expect(r.rows.map((x) => x.code)).toEqual(["UCD"]);
      expect(JSON.stringify(r.rows)).not.toContain(b.inst.secret);
    });
    await expect(
      withTenant(a.inst.id, (tx) => tx.execute(sql`update institutions set name = 'diretas'`)),
    ).rejects.toThrow();
  });
});

describe("RLS: tenant context does not leak between transactions/connections", () => {
  it("the context is transaction-local: afterwards the connection is back to no tenant", async () => {
    const { a } = await twoFullCampuses();
    await withTenant(a.inst.id, async (tx) => {
      const r = await tx.execute<{ n: number }>(sql`select count(*)::int as n from invoices`);
      expect(firstCount(r.rows)).toBe(1);
    });
    const after = await db.execute<{ v: string | null }>(sql`select current_setting('app.institution_id', true) as v`);
    expect([null, ""]).toContain(after.rows[0].v);
    const r = await db.execute<{ n: number }>(sql`select count(*)::int as n from invoices`);
    expect(firstCount(r.rows)).toBe(0);
  });

  it("40 requests alternating tenant A/B/no tenant on the same pool never see each other's data", async () => {
    const { a, b } = await twoFullCampuses();
    const result = await Promise.all(
      Array.from({ length: 40 }, (_, i) => {
        const q = sql`select institution_id from invoices`;
        if (i % 3 === 0) return withTenant(a.inst.id, (tx) => tx.execute<{ institution_id: string }>(q)).then((r) => ["A", r.rows] as const);
        if (i % 3 === 1) return withTenant(b.inst.id, (tx) => tx.execute<{ institution_id: string }>(q)).then((r) => ["B", r.rows] as const);
        return db.execute<{ institution_id: string }>(q).then((r) => ["-", r.rows] as const);
      }),
    );
    for (const [who, rows] of result) {
      if (who === "A") expect(rows.map((r) => r.institution_id)).toEqual([a.inst.id]);
      if (who === "B") expect(rows.map((r) => r.institution_id)).toEqual([b.inst.id]);
      if (who === "-") expect(rows).toHaveLength(0);
    }
  });

  it("withTenant rejects an institutionId that is not a UUID (prevents odd values entering the context)", async () => {
    await expect(withTenant("bukan-uuid'; drop table x;--", async () => 1)).rejects.toThrow(/tidak valid/);
  });
});

describe("RLS: pre-tenant lookup functions and webhook audit", () => {
  it("findUserByEmail returns only the needed columns and only one user", async () => {
    const { mA } = await twoFullCampuses();
    const { rows } = await dbAdmin.execute<{ email: string }>(sql`select email from users where id = ${mA.ctx.userId}`);
    const u = await findUserByEmail(rows[0].email);
    expect(Object.keys(u!).sort()).toEqual(["email", "id", "institution_id", "name", "password_hash", "role"]);
    expect(await findUserByEmail("tidak-ada@contoh.test")).toBeUndefined();
  });

  it("findTakenEmails sees across institutions, but returns only the requested emails", async () => {
    const { mB } = await twoFullCampuses();
    const { rows } = await dbAdmin.execute<{ email: string }>(sql`select email from users where id = ${mB.ctx.userId}`);
    const result = await findTakenEmails([rows[0].email, "bebas@contoh.test", 'ti"ck@contoh.test']);
    expect([...result]).toEqual([rows[0].email]);
    expect(await findTakenEmails([])).toEqual(new Set());
  });

  it("findInstitutionByCode for the webhook returns the secret only through this function", async () => {
    const { b } = await twoFullCampuses();
    expect((await findInstitutionByCode("ITBH"))?.hmac_secret).toBe(b.inst.secret);
    expect(await findInstitutionByCode("XXX")).toBeUndefined();
  });

  it("an institution-less webhook audit row can be WRITTEN but is not readable by any tenant", async () => {
    const { a } = await twoFullCampuses();
    await processWebhook("bukan json", "x");
    const admin = await dbAdmin.execute<{ n: number }>(sql`select count(*)::int as n from webhook_events where institution_id is null`);
    expect(firstCount(admin.rows)).toBe(1);
    await withTenant(a.inst.id, async (tx) => {
      const r = await tx.execute<{ n: number }>(sql`select count(*)::int as n from webhook_events where institution_id is null`);
      expect(firstCount(r.rows)).toBe(0);
    });
  });
});
