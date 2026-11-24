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

/** Dua kampus dengan SEMUA tabel terisi (termasuk krs_item, api_keys, webhook_events). */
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

/** Drizzle membungkus galat Postgres ("Failed query"); pesan aslinya ada di `cause`. */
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

describe("RLS: peran dan konfigurasi", () => {
  it("aplikasi berjalan sebagai portal_app: bukan superuser, tanpa BYPASSRLS", async () => {
    const r = await db.execute<{ current_user: string; rolsuper: boolean; rolbypassrls: boolean }>(
      sql`select current_user, rolsuper, rolbypassrls from pg_roles where rolname = current_user`,
    );
    expect(r.rows[0]).toMatchObject({ current_user: "portal_app", rolsuper: false, rolbypassrls: false });
  });

  it("pengaman menolak koneksi superuser/BYPASSRLS, dan menerima portal_app", async () => {
    await expect(assertRoleWithoutBypass(adminPool)).rejects.toThrow(/melewati Row-Level Security/);
    const { pool } = await import("@/db/client");
    await expect(assertRoleWithoutBypass(pool)).resolves.toBeUndefined();
  });

  it("RLS aktif DAN dipaksa (FORCE) di semua tabel bertenant serta institusi", async () => {
    const r = await dbAdmin.execute<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      sql`select relname, relrowsecurity, relforcerowsecurity from pg_class
          where relname in (${sql.join([...TENANT_TABLES, "institutions"].map((t) => sql`${t}`), sql`, `)})`,
    );
    expect(r.rows).toHaveLength(TENANT_TABLES.length + 1);
    for (const row of r.rows) {
      expect(row, row.relname).toMatchObject({ relrowsecurity: true, relforcerowsecurity: true });
    }
  });

  it("aplikasi tidak bisa mematikan RLS, mengganti peran, mengubah skema, atau TRUNCATE", async () => {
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

describe("RLS: fail-closed tanpa konteks tenant", () => {
  it("tanpa withTenant, SEMUA tabel tampak kosong walau datanya ada", async () => {
    await twoFullCampuses();
    for (const t of [...TENANT_TABLES, "institutions"]) {
      const r = await db.execute<{ n: number }>(sql.raw(`select count(*)::int as n from ${t}`));
      expect(firstCount(r.rows), t).toBe(0);
    }
    // Pembanding: klien admin melihat datanya, jadi kosongnya berasal dari RLS, bukan dari data.
    const admin = await dbAdmin.execute<{ n: number }>(sql`select count(*)::int as n from invoices`);
    expect(firstCount(admin.rows)).toBe(2);
  });

  it("tanpa konteks, INSERT ditolak oleh kebijakan", async () => {
    const { a } = await twoFullCampuses();
    await expectRlsRejection(
      db.execute(sql`insert into classes (institution_id, semester_id, code, course_name, credits, quota, weekday, start_time, end_time)
        values (${a.inst.id}, ${a.sem.id}, 'X', 'X', 3, 10, 'monday', '08:00', '09:00')`),
    );
  });
});

describe("RLS: isolasi walau query LUPA memfilter institusi", () => {
  it("SELECT tanpa WHERE hanya mengembalikan baris tenant sendiri, di semua tabel", async () => {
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

  it("UPDATE dan DELETE tanpa WHERE hanya menyentuh baris tenant sendiri", async () => {
    const { a, b } = await twoFullCampuses();
    await seedClass(a.inst.id, a.sem.id, { code: "A-2" });
    await seedClass(b.inst.id, b.sem.id, { code: "B-2" });

    const upd = await withTenant(a.inst.id, (tx) => tx.execute(sql`update classes set quota = 77`));
    expect(upd.rowCount).toBe(2); // 2 kelas milik A saja
    const del = await withTenant(a.inst.id, (tx) => tx.execute(sql`delete from classes where enrolled_count = 0`));
    expect(del.rowCount).toBe(1);

    const remaining = await dbAdmin.execute<{ institution_id: string; quota: number }>(
      sql`select institution_id, quota from classes order by code`,
    );
    const ownedByB = remaining.rows.filter((r) => r.institution_id === b.inst.id);
    expect(ownedByB).toHaveLength(2);
    expect(ownedByB.every((r) => r.quota !== 77)).toBe(true);
  });

  it("menulis baris dengan institusi_id milik tenant LAIN ditolak", async () => {
    const { a, b } = await twoFullCampuses();
    await expectRlsRejection(
      withTenant(a.inst.id, (tx) =>
        tx.execute(sql`insert into classes (institution_id, semester_id, code, course_name, credits, quota, weekday, start_time, end_time)
          values (${b.inst.id}, ${b.sem.id}, 'CURANG', 'X', 3, 10, 'monday', '08:00', '09:00')`),
      ),
    );
  });

  it("memindahkan baris ke tenant lain lewat UPDATE ditolak (WITH CHECK)", async () => {
    const { a, b } = await twoFullCampuses();
    await expect(
      withTenant(a.inst.id, (tx) => tx.execute(sql`update classes set institution_id = ${b.inst.id}`)),
    ).rejects.toThrow();
  });

  it("tenant tidak bisa membaca secret HMAC institusi lain, dan tidak bisa mengubah institusi", async () => {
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

describe("RLS: konteks tenant tidak bocor antar transaksi/koneksi", () => {
  it("konteks bersifat lokal-transaksi: setelah selesai, koneksi kembali tanpa tenant", async () => {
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

  it("40 request bergantian tenant A/B/tanpa tenant di pool yang sama tidak saling melihat data", async () => {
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

  it("withTenant menolak institusiId yang bukan UUID (mencegah nilai aneh masuk ke konteks)", async () => {
    await expect(withTenant("bukan-uuid'; drop table x;--", async () => 1)).rejects.toThrow(/tidak valid/);
  });
});

describe("RLS: fungsi pencarian pra-tenant dan audit webhook", () => {
  it("findUserByEmail hanya mengembalikan kolom yang diperlukan dan hanya satu pengguna", async () => {
    const { mA } = await twoFullCampuses();
    const { rows } = await dbAdmin.execute<{ email: string }>(sql`select email from users where id = ${mA.ctx.userId}`);
    const u = await findUserByEmail(rows[0].email);
    expect(Object.keys(u!).sort()).toEqual(["email", "id", "institution_id", "name", "password_hash", "role"]);
    expect(await findUserByEmail("tidak-ada@contoh.test")).toBeUndefined();
  });

  it("findTakenEmails melihat lintas institusi, tetapi hanya mengembalikan email yang diminta", async () => {
    const { mB } = await twoFullCampuses();
    const { rows } = await dbAdmin.execute<{ email: string }>(sql`select email from users where id = ${mB.ctx.userId}`);
    const result = await findTakenEmails([rows[0].email, "bebas@contoh.test", 'ti"ck@contoh.test']);
    expect([...result]).toEqual([rows[0].email]);
    expect(await findTakenEmails([])).toEqual(new Set());
  });

  it("findInstitutionByCode untuk webhook mengembalikan secret hanya lewat fungsi ini", async () => {
    const { b } = await twoFullCampuses();
    expect((await findInstitutionByCode("ITBH"))?.hmac_secret).toBe(b.inst.secret);
    expect(await findInstitutionByCode("XXX")).toBeUndefined();
  });

  it("audit webhook tanpa institusi bisa DITULIS tetapi tidak terbaca tenant mana pun", async () => {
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
