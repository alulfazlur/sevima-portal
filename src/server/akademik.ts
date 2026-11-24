import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/db/client";
import { withTenant } from "@/db/tenant";
import { kelas, periodeKrs, semester } from "@/db/schema";
import { AppError, requireRole, type Ctx } from "./core";

const jam = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Format jam HH:MM");

export const kelasInput = z
  .object({
    semesterId: z.string().uuid(),
    kode: z.string().trim().min(1).max(20),
    mataKuliah: z.string().trim().min(1).max(120),
    sks: z.coerce.number().int().min(1).max(6),
    kuota: z.coerce.number().int().min(0).max(1000),
    hari: z.enum(["senin", "selasa", "rabu", "kamis", "jumat", "sabtu"]),
    jamMulai: jam,
    jamSelesai: jam,
  })
  .refine((v) => v.jamMulai < v.jamSelesai, {
    message: "Jam selesai harus setelah jam mulai",
    path: ["jamSelesai"],
  });
/** Tipe input mentah (form mengirim string; z.coerce mengubahnya jadi angka). */
export type KelasInput = z.input<typeof kelasInput>;

export async function listSemesters(ctx: Ctx) {
  requireRole(ctx, "admin_akademik");
  return withTenant(ctx.institusiId, (tx) =>
    tx
      .select()
      .from(semester)
      .where(eq(semester.institusiId, ctx.institusiId))
      .orderBy(asc(semester.kode)),
  );
}

export async function listClassesForAdmin(ctx: Ctx) {
  requireRole(ctx, "admin_akademik");
  return withTenant(ctx.institusiId, (tx) =>
    tx
      .select({
        id: kelas.id,
        kode: kelas.kode,
        mataKuliah: kelas.mataKuliah,
        sks: kelas.sks,
        kuota: kelas.kuota,
        terisi: kelas.terisi,
        hari: kelas.hari,
        jamMulai: kelas.jamMulai,
        jamSelesai: kelas.jamSelesai,
        semesterId: kelas.semesterId,
        semester: semester.nama,
      })
      .from(kelas)
      .innerJoin(
        semester,
        and(eq(semester.institusiId, kelas.institusiId), eq(semester.id, kelas.semesterId)),
      )
      .where(eq(kelas.institusiId, ctx.institusiId))
      .orderBy(asc(semester.kode), asc(kelas.kode)),
  );
}

async function assertSemesterBelongsToInstitution(tx: Tx, ctx: Ctx, semesterId: string) {
  const [s] = await tx
    .select({ id: semester.id })
    .from(semester)
    .where(and(eq(semester.institusiId, ctx.institusiId), eq(semester.id, semesterId)));
  if (!s) throw new AppError("semester_tidak_ditemukan", "Semester tidak ditemukan.", 404);
}

export async function createClass(ctx: Ctx, input: KelasInput) {
  requireRole(ctx, "admin_akademik");
  const v = kelasInput.parse(input);
  return withTenant(ctx.institusiId, async (tx) => {
    await assertSemesterBelongsToInstitution(tx, ctx, v.semesterId);
    const [row] = await tx
      .insert(kelas)
      .values({ ...v, institusiId: ctx.institusiId })
      .onConflictDoNothing()
      .returning({ id: kelas.id });
    if (!row) {
      throw new AppError("kode_kelas_dipakai", "Kode kelas sudah dipakai di semester ini.", 409);
    }
    return row;
  });
}

export async function updateClass(ctx: Ctx, id: string, input: KelasInput) {
  requireRole(ctx, "admin_akademik");
  const v = kelasInput.parse(input);
  return withTenant(ctx.institusiId, async (tx) => {
    await assertSemesterBelongsToInstitution(tx, ctx, v.semesterId);
    // kuota tidak boleh diturunkan di bawah jumlah peserta yang sudah ada.
    const [row] = await tx
      .update(kelas)
      .set(v)
      .where(
        and(
          eq(kelas.institusiId, ctx.institusiId),
          eq(kelas.id, id),
          sql`${kelas.terisi} <= ${v.kuota}`,
        ),
      )
      .returning({ id: kelas.id });
    if (!row) {
      const [ada] = await tx
        .select({ terisi: kelas.terisi })
        .from(kelas)
        .where(and(eq(kelas.institusiId, ctx.institusiId), eq(kelas.id, id)));
      if (!ada) throw new AppError("kelas_tidak_ditemukan", "Kelas tidak ditemukan.", 404);
      throw new AppError(
        "kuota_kurang_dari_peserta",
        `Kuota tidak boleh di bawah jumlah peserta saat ini (${ada.terisi}).`,
        409,
      );
    }
    return row;
  });
}

export async function deleteClass(ctx: Ctx, id: string) {
  requireRole(ctx, "admin_akademik");
  const [row] = await withTenant(ctx.institusiId, (tx) =>
    tx
      .delete(kelas)
      .where(and(eq(kelas.institusiId, ctx.institusiId), eq(kelas.id, id), eq(kelas.terisi, 0)))
      .returning({ id: kelas.id }),
  );
  if (!row) {
    throw new AppError(
      "kelas_tidak_bisa_dihapus",
      "Kelas tidak ditemukan atau sudah memiliki peserta.",
      409,
    );
  }
}

export async function listPeriods(ctx: Ctx) {
  requireRole(ctx, "admin_akademik");
  return withTenant(ctx.institusiId, (tx) =>
    tx
      .select({
        id: periodeKrs.id,
        semesterId: periodeKrs.semesterId,
        semester: semester.nama,
        mulai: periodeKrs.mulai,
        selesai: periodeKrs.selesai,
      })
      .from(periodeKrs)
      .innerJoin(
        semester,
        and(eq(semester.institusiId, periodeKrs.institusiId), eq(semester.id, periodeKrs.semesterId)),
      )
      .where(eq(periodeKrs.institusiId, ctx.institusiId))
      .orderBy(asc(semester.kode)),
  );
}

export const periodeInput = z
  .object({ semesterId: z.string().uuid(), mulai: z.coerce.date(), selesai: z.coerce.date() })
  .refine((v) => v.mulai < v.selesai, {
    message: "Tanggal selesai harus setelah tanggal mulai",
    path: ["selesai"],
  });

/** Satu periode per semester; menyimpan ulang = memperbarui. */
export async function savePeriod(ctx: Ctx, input: z.input<typeof periodeInput>) {
  requireRole(ctx, "admin_akademik");
  const v = periodeInput.parse(input);
  await withTenant(ctx.institusiId, async (tx) => {
    await assertSemesterBelongsToInstitution(tx, ctx, v.semesterId);
    await tx
      .insert(periodeKrs)
      .values({ ...v, institusiId: ctx.institusiId })
      .onConflictDoUpdate({
        target: [periodeKrs.institusiId, periodeKrs.semesterId],
        set: { mulai: v.mulai, selesai: v.selesai },
      });
  });
}
