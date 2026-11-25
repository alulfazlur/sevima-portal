import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/db/client";
import { withTenant } from "@/db/tenant";
import { classes, enrollmentPeriods, semesters } from "@/db/schema";
import { AppError, requireRole, type Ctx } from "./core";

const timeRange = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Format jam HH:MM");

export const classInput = z
  .object({
    semesterId: z.string().uuid(),
    code: z.string().trim().min(1).max(20),
    courseName: z.string().trim().min(1).max(120),
    credits: z.coerce.number().int().min(1).max(6),
    quota: z.coerce.number().int().min(0).max(1000),
    weekday: z.enum(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]),
    startTime: timeRange,
    endTime: timeRange,
  })
  .refine((v) => v.startTime < v.endTime, {
    message: "Jam selesai harus setelah jam mulai",
    path: ["jamSelesai"],
  });
/** Raw input type (the form sends strings; z.coerce turns them into numbers). */
export type ClassInput = z.input<typeof classInput>;

export async function listSemesters(ctx: Ctx) {
  requireRole(ctx, "academic_admin");
  return withTenant(ctx.institutionId, (tx) =>
    tx
      .select()
      .from(semesters)
      .where(eq(semesters.institutionId, ctx.institutionId))
      .orderBy(asc(semesters.code)),
  );
}

export async function listClassesForAdmin(ctx: Ctx) {
  requireRole(ctx, "academic_admin");
  return withTenant(ctx.institutionId, (tx) =>
    tx
      .select({
        id: classes.id,
        code: classes.code,
        courseName: classes.courseName,
        credits: classes.credits,
        quota: classes.quota,
        enrolledCount: classes.enrolledCount,
        weekday: classes.weekday,
        startTime: classes.startTime,
        endTime: classes.endTime,
        semesterId: classes.semesterId,
        semester: semesters.name,
      })
      .from(classes)
      .innerJoin(
        semesters,
        and(eq(semesters.institutionId, classes.institutionId), eq(semesters.id, classes.semesterId)),
      )
      .where(eq(classes.institutionId, ctx.institutionId))
      .orderBy(asc(semesters.code), asc(classes.code)),
  );
}

async function assertSemesterBelongsToInstitution(tx: Tx, ctx: Ctx, semesterId: string) {
  const [s] = await tx
    .select({ id: semesters.id })
    .from(semesters)
    .where(and(eq(semesters.institutionId, ctx.institutionId), eq(semesters.id, semesterId)));
  if (!s) throw new AppError("semester_not_found", "Semester tidak ditemukan.", 404);
}

export async function createClass(ctx: Ctx, input: ClassInput) {
  requireRole(ctx, "academic_admin");
  const v = classInput.parse(input);
  return withTenant(ctx.institutionId, async (tx) => {
    await assertSemesterBelongsToInstitution(tx, ctx, v.semesterId);
    const [row] = await tx
      .insert(classes)
      .values({ ...v, institutionId: ctx.institutionId })
      .onConflictDoNothing()
      .returning({ id: classes.id });
    if (!row) {
      throw new AppError("class_code_taken", "Kode kelas sudah dipakai di semester ini.", 409);
    }
    return row;
  });
}

export async function updateClass(ctx: Ctx, id: string, input: ClassInput) {
  requireRole(ctx, "academic_admin");
  const v = classInput.parse(input);
  return withTenant(ctx.institutionId, async (tx) => {
    await assertSemesterBelongsToInstitution(tx, ctx, v.semesterId);
    // quota cannot be lowered below the number of existing participants.
    const [row] = await tx
      .update(classes)
      .set(v)
      .where(
        and(
          eq(classes.institutionId, ctx.institutionId),
          eq(classes.id, id),
          sql`${classes.enrolledCount} <= ${v.quota}`,
        ),
      )
      .returning({ id: classes.id });
    if (!row) {
      const [existing] = await tx
        .select({ enrolledCount: classes.enrolledCount })
        .from(classes)
        .where(and(eq(classes.institutionId, ctx.institutionId), eq(classes.id, id)));
      if (!existing) throw new AppError("class_not_found", "Kelas tidak ditemukan.", 404);
      throw new AppError(
        "quota_below_participants",
        `Kuota tidak boleh di bawah jumlah peserta saat ini (${existing.enrolledCount}).`,
        409,
      );
    }
    return row;
  });
}

export async function deleteClass(ctx: Ctx, id: string) {
  requireRole(ctx, "academic_admin");
  const [row] = await withTenant(ctx.institutionId, (tx) =>
    tx
      .delete(classes)
      .where(and(eq(classes.institutionId, ctx.institutionId), eq(classes.id, id), eq(classes.enrolledCount, 0)))
      .returning({ id: classes.id }),
  );
  if (!row) {
    throw new AppError(
      "class_not_deletable",
      "Kelas tidak ditemukan atau sudah memiliki peserta.",
      409,
    );
  }
}

export async function listPeriods(ctx: Ctx) {
  requireRole(ctx, "academic_admin");
  return withTenant(ctx.institutionId, (tx) =>
    tx
      .select({
        id: enrollmentPeriods.id,
        semesterId: enrollmentPeriods.semesterId,
        semester: semesters.name,
        startsAt: enrollmentPeriods.startsAt,
        endsAt: enrollmentPeriods.endsAt,
      })
      .from(enrollmentPeriods)
      .innerJoin(
        semesters,
        and(eq(semesters.institutionId, enrollmentPeriods.institutionId), eq(semesters.id, enrollmentPeriods.semesterId)),
      )
      .where(eq(enrollmentPeriods.institutionId, ctx.institutionId))
      .orderBy(asc(semesters.code)),
  );
}

export const periodInput = z
  .object({ semesterId: z.string().uuid(), startsAt: z.coerce.date(), endsAt: z.coerce.date() })
  .refine((v) => v.startsAt < v.endsAt, {
    message: "Tanggal selesai harus setelah tanggal mulai",
    path: ["selesai"],
  });

/** One period per semester; saving again = updating. */
export async function savePeriod(ctx: Ctx, input: z.input<typeof periodInput>) {
  requireRole(ctx, "academic_admin");
  const v = periodInput.parse(input);
  await withTenant(ctx.institutionId, async (tx) => {
    await assertSemesterBelongsToInstitution(tx, ctx, v.semesterId);
    await tx
      .insert(enrollmentPeriods)
      .values({ ...v, institutionId: ctx.institutionId })
      .onConflictDoUpdate({
        target: [enrollmentPeriods.institutionId, enrollmentPeriods.semesterId],
        set: { startsAt: v.startsAt, endsAt: v.endsAt },
      });
  });
}
