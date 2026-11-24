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
import { enrollInClass } from "@/server/krs";
import { processWebhook } from "@/server/webhook";
import {
  seedCampus,
  seedClass,
  seedStudent,
  seedInvoice,
  seedUser,
  resetDb,
} from "./helpers";

const TABEL_TENANT = [
  "users", "mahasiswa", "semester", "tagihan", "kelas",
  "periode_krs", "krs_item", "api_keys", "webhook_events",
] as const;

/** Dua kampus dengan SEMUA tabel terisi (termasuk krs_item, api_keys, webhook_events). */
async function twoFullCampuses() {
  const a = await seedCampus("UCD");
  const b = await seedCampus("ITBH");
  const mA = await seedStudent(a.inst.id, "A001");
  const mB = await seedStudent(b.inst.id, "B001");
  await seedInvoice(a.inst.id, mA.mahasiswa.id, a.sem.id, { nomor: "UKT-1", status: "lunas" });
  await seedInvoice(b.inst.id, mB.mahasiswa.id, b.sem.id, { nomor: "UKT-1", status: "lunas" });
  const kA = await seedClass(a.inst.id, a.sem.id, { kode: "MK-A" });
  const kB = await seedClass(b.inst.id, b.sem.id, { kode: "MK-B" });
  await enrollInClass(mA.ctx, kA.id);
  await enrollInClass(mB.ctx, kB.id);
  const opA = await seedUser(a.inst.id, "operator");
  const opB = await seedUser(b.inst.id, "operator");
  await createApiKey(opA, "Mitra A");
  await createApiKey(opB, "Mitra B");
  for (const k of [a, b]) {
    const raw = JSON.stringify({ event_id: `e-${k.inst.kode}`, event: "payment.success", institusi: k.inst.kode, nomor_tagihan: "UKT-1" });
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
          where relname in (${sql.join([...TABEL_TENANT, "institusi"].map((t) => sql`${t}`), sql`, `)})`,
    );
    expect(r.rows).toHaveLength(TABEL_TENANT.length + 1);
    for (const row of r.rows) {
      expect(row, row.relname).toMatchObject({ relrowsecurity: true, relforcerowsecurity: true });
    }
  });

  it("aplikasi tidak bisa mematikan RLS, mengganti peran, mengubah skema, atau TRUNCATE", async () => {
    for (const stmt of [
      "ALTER TABLE tagihan DISABLE ROW LEVEL SECURITY",
      "ALTER TABLE tagihan NO FORCE ROW LEVEL SECURITY",
      "DROP POLICY tenant_isolation ON tagihan",
      "SET ROLE postgres",
      "DROP TABLE tagihan",
      "TRUNCATE tagihan",
      "ALTER ROLE portal_app BYPASSRLS",
    ]) {
      await expect(db.execute(sql.raw(stmt)), stmt).rejects.toThrow();
    }
  });
});

describe("RLS: fail-closed tanpa konteks tenant", () => {
  it("tanpa withTenant, SEMUA tabel tampak kosong walau datanya ada", async () => {
    await twoFullCampuses();
    for (const t of [...TABEL_TENANT, "institusi"]) {
      const r = await db.execute<{ n: number }>(sql.raw(`select count(*)::int as n from ${t}`));
      expect(firstCount(r.rows), t).toBe(0);
    }
    // Pembanding: klien admin melihat datanya, jadi kosongnya berasal dari RLS, bukan dari data.
    const admin = await dbAdmin.execute<{ n: number }>(sql`select count(*)::int as n from tagihan`);
    expect(firstCount(admin.rows)).toBe(2);
  });

  it("tanpa konteks, INSERT ditolak oleh kebijakan", async () => {
    const { a } = await twoFullCampuses();
    await expectRlsRejection(
      db.execute(sql`insert into kelas (institusi_id, semester_id, kode, mata_kuliah, sks, kuota, hari, jam_mulai, jam_selesai)
        values (${a.inst.id}, ${a.sem.id}, 'X', 'X', 3, 10, 'senin', '08:00', '09:00')`),
    );
  });
});

describe("RLS: isolasi walau query LUPA memfilter institusi", () => {
  it("SELECT tanpa WHERE hanya mengembalikan baris tenant sendiri, di semua tabel", async () => {
    const { a } = await twoFullCampuses();
    await withTenant(a.inst.id, async (tx) => {
      for (const t of TABEL_TENANT) {
        const r = await tx.execute<{ institusi_id: string }>(
          sql.raw(`select distinct institusi_id from ${t}`),
        );
        expect(r.rows.map((x) => x.institusi_id), t).toEqual([a.inst.id]);
      }
    });
  });

  it("UPDATE dan DELETE tanpa WHERE hanya menyentuh baris tenant sendiri", async () => {
    const { a, b } = await twoFullCampuses();
    await seedClass(a.inst.id, a.sem.id, { kode: "A-2" });
    await seedClass(b.inst.id, b.sem.id, { kode: "B-2" });

    const upd = await withTenant(a.inst.id, (tx) => tx.execute(sql`update kelas set kuota = 77`));
    expect(upd.rowCount).toBe(2); // 2 kelas milik A saja
    const del = await withTenant(a.inst.id, (tx) => tx.execute(sql`delete from kelas where terisi = 0`));
    expect(del.rowCount).toBe(1);

    const sisa = await dbAdmin.execute<{ institusi_id: string; kuota: number }>(
      sql`select institusi_id, kuota from kelas order by kode`,
    );
    const milikB = sisa.rows.filter((r) => r.institusi_id === b.inst.id);
    expect(milikB).toHaveLength(2);
    expect(milikB.every((r) => r.kuota !== 77)).toBe(true);
  });

  it("menulis baris dengan institusi_id milik tenant LAIN ditolak", async () => {
    const { a, b } = await twoFullCampuses();
    await expectRlsRejection(
      withTenant(a.inst.id, (tx) =>
        tx.execute(sql`insert into kelas (institusi_id, semester_id, kode, mata_kuliah, sks, kuota, hari, jam_mulai, jam_selesai)
          values (${b.inst.id}, ${b.sem.id}, 'CURANG', 'X', 3, 10, 'senin', '08:00', '09:00')`),
      ),
    );
  });

  it("memindahkan baris ke tenant lain lewat UPDATE ditolak (WITH CHECK)", async () => {
    const { a, b } = await twoFullCampuses();
    await expect(
      withTenant(a.inst.id, (tx) => tx.execute(sql`update kelas set institusi_id = ${b.inst.id}`)),
    ).rejects.toThrow();
  });

  it("tenant tidak bisa membaca secret HMAC institusi lain, dan tidak bisa mengubah institusi", async () => {
    const { a, b } = await twoFullCampuses();
    await withTenant(a.inst.id, async (tx) => {
      const r = await tx.execute<{ kode: string; hmac_secret: string }>(sql`select kode, hmac_secret from institusi`);
      expect(r.rows.map((x) => x.kode)).toEqual(["UCD"]);
      expect(JSON.stringify(r.rows)).not.toContain(b.inst.secret);
    });
    await expect(
      withTenant(a.inst.id, (tx) => tx.execute(sql`update institusi set nama = 'diretas'`)),
    ).rejects.toThrow();
  });
});

describe("RLS: konteks tenant tidak bocor antar transaksi/koneksi", () => {
  it("konteks bersifat lokal-transaksi: setelah selesai, koneksi kembali tanpa tenant", async () => {
    const { a } = await twoFullCampuses();
    await withTenant(a.inst.id, async (tx) => {
      const r = await tx.execute<{ n: number }>(sql`select count(*)::int as n from tagihan`);
      expect(firstCount(r.rows)).toBe(1);
    });
    const sesudah = await db.execute<{ v: string | null }>(sql`select current_setting('app.institusi_id', true) as v`);
    expect([null, ""]).toContain(sesudah.rows[0].v);
    const r = await db.execute<{ n: number }>(sql`select count(*)::int as n from tagihan`);
    expect(firstCount(r.rows)).toBe(0);
  });

  it("40 request bergantian tenant A/B/tanpa tenant di pool yang sama tidak saling melihat data", async () => {
    const { a, b } = await twoFullCampuses();
    const hasil = await Promise.all(
      Array.from({ length: 40 }, (_, i) => {
        const q = sql`select institusi_id from tagihan`;
        if (i % 3 === 0) return withTenant(a.inst.id, (tx) => tx.execute<{ institusi_id: string }>(q)).then((r) => ["A", r.rows] as const);
        if (i % 3 === 1) return withTenant(b.inst.id, (tx) => tx.execute<{ institusi_id: string }>(q)).then((r) => ["B", r.rows] as const);
        return db.execute<{ institusi_id: string }>(q).then((r) => ["-", r.rows] as const);
      }),
    );
    for (const [siapa, rows] of hasil) {
      if (siapa === "A") expect(rows.map((r) => r.institusi_id)).toEqual([a.inst.id]);
      if (siapa === "B") expect(rows.map((r) => r.institusi_id)).toEqual([b.inst.id]);
      if (siapa === "-") expect(rows).toHaveLength(0);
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
    expect(Object.keys(u!).sort()).toEqual(["email", "id", "institusi_id", "nama", "password_hash", "role"]);
    expect(await findUserByEmail("tidak-ada@contoh.test")).toBeUndefined();
  });

  it("findTakenEmails melihat lintas institusi, tetapi hanya mengembalikan email yang diminta", async () => {
    const { mB } = await twoFullCampuses();
    const { rows } = await dbAdmin.execute<{ email: string }>(sql`select email from users where id = ${mB.ctx.userId}`);
    const hasil = await findTakenEmails([rows[0].email, "bebas@contoh.test", 'ti"ck@contoh.test']);
    expect([...hasil]).toEqual([rows[0].email]);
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
    const admin = await dbAdmin.execute<{ n: number }>(sql`select count(*)::int as n from webhook_events where institusi_id is null`);
    expect(firstCount(admin.rows)).toBe(1);
    await withTenant(a.inst.id, async (tx) => {
      const r = await tx.execute<{ n: number }>(sql`select count(*)::int as n from webhook_events where institusi_id is null`);
      expect(firstCount(r.rows)).toBe(0);
    });
  });
});
