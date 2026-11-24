import { and, count, desc, eq, ilike, or } from "drizzle-orm";
import { withTenant } from "@/db/tenant";
import { institutions, students, semesters, invoices } from "@/db/schema";
import { AppError, requireRole, type Ctx } from "./core";
import { mockGateway } from "./gateway";
import { getStudent } from "./enrollment";

export type InvoiceStatus = "unpaid" | "paid" | "expired";

/** Current-semester UKT invoice of the logged-in student. */
export async function getMyInvoice(ctx: Ctx) {
  return withTenant(ctx.institutionId, async (tx) => {
    const m = await getStudent(tx, ctx);
    const [row] = await tx
      .select({
        id: invoices.id,
        number: invoices.number,
        amount: invoices.amount,
        status: invoices.status,
        dueAt: invoices.dueAt,
        paidAt: invoices.paidAt,
        semester: semesters.name,
      })
      .from(invoices)
      .innerJoin(
        semesters,
        and(
          eq(semesters.institutionId, invoices.institutionId),
          eq(semesters.id, invoices.semesterId),
          eq(semesters.isCurrent, true),
        ),
      )
      .where(and(eq(invoices.institutionId, ctx.institutionId), eq(invoices.studentId, m.id)));
    return row ?? null;
  });
}

/** Starts a payment through the gateway; returns the payment page URL. */
export async function startPayment(ctx: Ctx, invoiceId: string) {
    // 1) read (short transaction)
  const { t, code } = await withTenant(ctx.institutionId, async (tx) => {
    const m = await getStudent(tx, ctx);
    const [t] = await tx
      .select()
      .from(invoices)
      .where(
        and(
          eq(invoices.institutionId, ctx.institutionId),
          eq(invoices.id, invoiceId),
          eq(invoices.studentId, m.id),
        ),
      );
    if (!t) throw new AppError("invoice_not_found", "Tagihan tidak ditemukan.", 404);
    if (t.status === "paid") {
      throw new AppError("already_paid", "Tagihan ini sudah lunas.", 409);
    }
    const [inst] = await tx.select().from(institutions).where(eq(institutions.id, ctx.institutionId));
    return { t, code: inst.code };
  });

    // 2) call the gateway OUTSIDE the transaction (a real gateway = HTTP, don't hold a DB connection)
  const charge = await mockGateway.createCharge({
    institutionCode: code,
    invoiceNumber: t.number,
    amount: t.amount,
  });

    // 3) store the reference
  await withTenant(ctx.institutionId, (tx) =>
    tx
      .update(invoices)
      .set({ gatewayRef: charge.reference, updatedAt: new Date() })
      .where(and(eq(invoices.institutionId, ctx.institutionId), eq(invoices.id, t.id))),
  );
  return { paymentUrl: charge.paymentUrl };
}

const PAGE_SIZE = 25;

/** Finance admin: invoices of their own institution only, with a status filter. */
export async function listInstitutionInvoices(
  ctx: Ctx,
  opts: { status?: InvoiceStatus; q?: string; page?: number } = {},
) {
  requireRole(ctx, "finance_admin");

  const q = opts.q?.trim();
  const like = q ? `%${q.replace(/[\\%_]/g, "\\$&")}%` : null;
  const where = and(
    eq(invoices.institutionId, ctx.institutionId),
    opts.status ? eq(invoices.status, opts.status) : undefined,
    like
      ? or(ilike(invoices.number, like), ilike(students.studentNumber, like), ilike(students.name, like))
      : undefined,
  );
  const page = Math.max(1, opts.page ?? 1);

  return withTenant(ctx.institutionId, async (tx) => {
    const rows = await tx
      .select({
        id: invoices.id,
        number: invoices.number,
        amount: invoices.amount,
        status: invoices.status,
        dueAt: invoices.dueAt,
        paidAt: invoices.paidAt,
        studentNumber: students.studentNumber,
        name: students.name,
        semester: semesters.name,
      })
      .from(invoices)
      .innerJoin(
        students,
        and(eq(students.institutionId, invoices.institutionId), eq(students.id, invoices.studentId)),
      )
      .innerJoin(
        semesters,
        and(eq(semesters.institutionId, invoices.institutionId), eq(semesters.id, invoices.semesterId)),
      )
      .where(where)
      .orderBy(desc(invoices.createdAt), desc(invoices.number))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE);

    const [{ total }] = await tx
      .select({ total: count() })
      .from(invoices)
      .innerJoin(
        students,
        and(eq(students.institutionId, invoices.institutionId), eq(students.id, invoices.studentId)),
      )
      .where(where);

    return { rows, total, page, pageSize: PAGE_SIZE };
  });
}

/** Invoice count per status for the user's institution. */
export async function getInvoiceSummary(ctx: Ctx) {
  requireRole(ctx, "finance_admin");
  const rows = await withTenant(ctx.institutionId, (tx) =>
    tx
      .select({ status: invoices.status, n: count() })
      .from(invoices)
      .where(eq(invoices.institutionId, ctx.institutionId))
      .groupBy(invoices.status),
  );
  const out = { unpaid: 0, paid: 0, expired: 0 };
  for (const r of rows) out[r.status] = r.n;
  return out;
}
