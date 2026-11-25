import { and, asc, eq, lt, sql } from "drizzle-orm";
import type { Db, Tx } from "@/db/client";
import { withTenant } from "@/db/tenant";
import { classes, enrollmentItems, students, enrollmentPeriods, semesters, invoices } from "@/db/schema";
import { AppError, requireRole, type Ctx } from "./core";

type Executor = Db | Tx;

export type LockReason =
  | "no_semester"
  | "no_invoice"
  | "unpaid"
  | "expired"
  | "no_period"
  | "period_not_open"
  | "period_closed";

const MESSAGES: Record<LockReason, string> = {
  no_semester: "Belum ada semester berjalan yang ditetapkan kampus.",
  no_invoice: "Tagihan UKT semester ini belum diterbitkan. Hubungi bagian keuangan kampus.",
  unpaid: "UKT semester berjalan belum lunas. Selesaikan pembayaran untuk membuka KRS.",
  expired: "Tagihan UKT sudah kedaluwarsa. Lakukan pembayaran ulang atau hubungi bagian keuangan.",
  no_period: "Periode KRS semester ini belum dibuat oleh admin akademik.",
  period_not_open: "Periode KRS belum dibuka.",
  period_closed: "Periode KRS sudah ditutup.",
};

export type AccessStatus = {
  open: boolean;
  reason?: LockReason;
  message?: string;
  semester?: typeof semesters.$inferSelect;
  period?: typeof enrollmentPeriods.$inferSelect;
  invoice?: typeof invoices.$inferSelect;
};

export async function getStudent(ex: Executor, ctx: Ctx) {
  requireRole(ctx, "student");
  const [m] = await ex
    .select()
    .from(students)
    .where(and(eq(students.institutionId, ctx.institutionId), eq(students.userId, ctx.userId)))
    .limit(1);
  if (!m) throw new AppError("student_not_found", "Data mahasiswa tidak ditemukan.", 404);
  return m;
}

/**
  * The ONLY place the "UKT must be paid before KRS" rule is defined.
  * Used by the UI (to show the lock reason) and by enrollInClass
  * (server-side enforcement), so the two can never differ.
 */
export async function checkEnrollmentAccess(
  ex: Executor,
  institutionId: string,
  studentId: string,
  now: Date,
): Promise<AccessStatus> {
  const [sem] = await ex
    .select()
    .from(semesters)
    .where(and(eq(semesters.institutionId, institutionId), eq(semesters.isCurrent, true)));
  if (!sem) return locked("no_semester");

  const [tag] = await ex
    .select()
    .from(invoices)
    .where(
      and(
        eq(invoices.institutionId, institutionId),
        eq(invoices.studentId, studentId),
        eq(invoices.semesterId, sem.id),
      ),
    );
  if (!tag) return locked("no_invoice", { semester: sem });
  if (tag.status !== "paid") {
    return locked(tag.status === "expired" ? "expired" : "unpaid", {
      semester: sem,
      invoice: tag,
    });
  }

  const [period] = await ex
    .select()
    .from(enrollmentPeriods)
    .where(and(eq(enrollmentPeriods.institutionId, institutionId), eq(enrollmentPeriods.semesterId, sem.id)));
  const ctxData = { semester: sem, invoice: tag, period: period };
  if (!period) return locked("no_period", ctxData);
  if (now < period.startsAt) return locked("period_not_open", ctxData);
  if (now > period.endsAt) return locked("period_closed", ctxData);

  return { open: true, ...ctxData };
}

function locked(reason: LockReason, extra: Partial<AccessStatus> = {}): AccessStatus {
  return { open: false, reason, message: MESSAGES[reason], ...extra };
}

export async function getEnrollmentAccess(ctx: Ctx, now = new Date()) {
  return withTenant(ctx.institutionId, async (tx) => {
    const m = await getStudent(tx, ctx);
    return checkEnrollmentAccess(tx, ctx.institutionId, m.id, now);
  });
}

/**
  * Enrolls in a class. All checks + adding the participant happen in a
  * single transaction. The quota is guarded by a conditional atomic UPDATE (enrolled_count < quota)
  * and the database CHECK constraint, not by an application-level "read then write".
 */
export async function enrollInClass(ctx: Ctx, classId: string, now = new Date()) {
  return withTenant(ctx.institutionId, async (tx) => {
    const m = await getStudent(tx, ctx);

    const access = await checkEnrollmentAccess(tx, ctx.institutionId, m.id, now);
    if (!access.open) {
      throw new AppError(access.reason!, access.message!, 403);
    }

    const [k] = await tx
      .select()
      .from(classes)
      .where(and(eq(classes.institutionId, ctx.institutionId), eq(classes.id, classId)));
    if (!k) throw new AppError("class_not_found", "Kelas tidak ditemukan.", 404);
    if (k.semesterId !== access.semester!.id) {
      throw new AppError("not_current_semester", "Kelas ini bukan untuk semester berjalan.", 422);
    }

    const [inserted] = await tx
      .insert(enrollmentItems)
      .values({ institutionId: ctx.institutionId, studentId: m.id, classId })
      .onConflictDoNothing()
      .returning({ id: enrollmentItems.id });
    if (!inserted) {
      throw new AppError("already_enrolled", "Kelas ini sudah ada di KRS Anda.", 409);
    }

    const [updated] = await tx
      .update(classes)
      .set({ enrolledCount: sql`${classes.enrolledCount} + 1` })
      .where(
        and(
          eq(classes.institutionId, ctx.institutionId),
          eq(classes.id, classId),
          lt(classes.enrolledCount, classes.quota),
        ),
      )
      .returning({ enrolledCount: classes.enrolledCount });
    if (!updated) {
            // Throwing an error rolls back the transaction, including the enrollment_items row above.
      throw new AppError("class_full", "Kuota kelas sudah penuh.", 409);
    }

    return { classId, enrolledCount: updated.enrolledCount };
  });
}

export async function dropClass(ctx: Ctx, classId: string, now = new Date()) {
  return withTenant(ctx.institutionId, async (tx) => {
    const m = await getStudent(tx, ctx);

    const [sem] = await tx
      .select()
      .from(semesters)
      .where(and(eq(semesters.institutionId, ctx.institutionId), eq(semesters.isCurrent, true)));
    const [period] = sem
      ? await tx
          .select()
          .from(enrollmentPeriods)
          .where(and(eq(enrollmentPeriods.institutionId, ctx.institutionId), eq(enrollmentPeriods.semesterId, sem.id)))
      : [];
    if (!period || now < period.startsAt || now > period.endsAt) {
      throw new AppError("period_closed", MESSAGES.period_closed, 403);
    }

    const [deleted] = await tx
      .delete(enrollmentItems)
      .where(
        and(
          eq(enrollmentItems.institutionId, ctx.institutionId),
          eq(enrollmentItems.studentId, m.id),
          eq(enrollmentItems.classId, classId),
        ),
      )
      .returning({ id: enrollmentItems.id });
    if (!deleted) throw new AppError("not_enrolled", "Kelas ini tidak ada di KRS Anda.", 404);

    await tx
      .update(classes)
      .set({ enrolledCount: sql`${classes.enrolledCount} - 1` })
      .where(and(eq(classes.institutionId, ctx.institutionId), eq(classes.id, classId)));
  });
}

/** Current-semester classes with remaining quota and an "already enrolled" flag. */
export async function listClassesForStudent(ctx: Ctx) {
  return withTenant(ctx.institutionId, async (tx) => {
    const m = await getStudent(tx, ctx);
    const rows = await tx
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
        enrolled: sql<boolean>`${enrollmentItems.id} is not null`,
      })
      .from(classes)
      .innerJoin(
        semesters,
        and(
          eq(semesters.institutionId, classes.institutionId),
          eq(semesters.id, classes.semesterId),
          eq(semesters.isCurrent, true),
        ),
      )
      .leftJoin(
        enrollmentItems,
        and(
          eq(enrollmentItems.institutionId, classes.institutionId),
          eq(enrollmentItems.classId, classes.id),
          eq(enrollmentItems.studentId, m.id),
        ),
      )
      .where(eq(classes.institutionId, ctx.institutionId))
      .orderBy(asc(classes.code));
    return rows.map((r) => ({ ...r, remaining: r.quota - r.enrolledCount }));
  });
}

export async function getMyEnrollment(ctx: Ctx) {
  return withTenant(ctx.institutionId, async (tx) => {
    const m = await getStudent(tx, ctx);
    const items = await tx
      .select({
        classId: classes.id,
        code: classes.code,
        courseName: classes.courseName,
        credits: classes.credits,
        weekday: classes.weekday,
        startTime: classes.startTime,
        endTime: classes.endTime,
      })
      .from(enrollmentItems)
      .innerJoin(
        classes,
        and(eq(classes.institutionId, enrollmentItems.institutionId), eq(classes.id, enrollmentItems.classId)),
      )
      .innerJoin(
        semesters,
        and(
          eq(semesters.institutionId, classes.institutionId),
          eq(semesters.id, classes.semesterId),
          eq(semesters.isCurrent, true),
        ),
      )
      .where(and(eq(enrollmentItems.institutionId, ctx.institutionId), eq(enrollmentItems.studentId, m.id)))
      .orderBy(asc(classes.code));
    return { items, totalCredits: items.reduce((n, i) => n + i.credits, 0) };
  });
}
