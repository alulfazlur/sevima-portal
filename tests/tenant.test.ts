import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { dbAdmin } from "@/db/admin";
import { classes, enrollmentItems, invoices } from "@/db/schema";
import { createClass, deleteClass, savePeriod, updateClass } from "@/server/academic";
import { enrollInClass, listClassesForStudent } from "@/server/enrollment";
import { listInstitutionInvoices, startPayment, getInvoiceSummary } from "@/server/invoices";
import {
  seedCampus,
  seedClass,
  seedStudent,
  seedInvoice,
  seedUser,
  resetDb,
} from "./helpers";

async function twoCampuses() {
  const a = await seedCampus("UCD");
  const b = await seedCampus("ITBH");
  const mA = await seedStudent(a.inst.id, "A001");
  const mB = await seedStudent(b.inst.id, "B001");
  // The SAME invoice number in two institutions (allowed).
  const tA = await seedInvoice(a.inst.id, mA.student.id, a.sem.id, { number: "UKT-0001", status: "paid" });
  const tB = await seedInvoice(b.inst.id, mB.student.id, b.sem.id, { number: "UKT-0001", status: "paid" });
  const kA = await seedClass(a.inst.id, a.sem.id, { code: "MK-A" });
  const kB = await seedClass(b.inst.id, b.sem.id, { code: "MK-B" });
  return { a, b, mA, mB, tA, tB, kA, kB };
}

beforeEach(resetDb);

describe("data isolation between institutions", () => {
  it("the finance admin only sees their own institution's invoices", async () => {
    const { a, b } = await twoCampuses();
    const adminA = await seedUser(a.inst.id, "finance_admin");
    const adminB = await seedUser(b.inst.id, "finance_admin");

    const listA = await listInstitutionInvoices(adminA);
    const listB = await listInstitutionInvoices(adminB);

    expect(listA.rows.map((r) => r.studentNumber)).toEqual(["A001"]);
    expect(listB.rows.map((r) => r.studentNumber)).toEqual(["B001"]);
    expect(listA.total).toBe(1);
  });

  it("search and status filter never leave the institution", async () => {
    const { a } = await twoCampuses();
    const adminA = await seedUser(a.inst.id, "finance_admin");
    // 'B001' is institution B's student number: it must not be found from A.
    expect((await listInstitutionInvoices(adminA, { q: "B001" })).rows).toHaveLength(0);
    expect((await listInstitutionInvoices(adminA, { status: "paid" })).rows).toHaveLength(1);
  });

  it("the invoice summary is computed per institution", async () => {
    const { a } = await twoCampuses();
    const adminA = await seedUser(a.inst.id, "finance_admin");
    expect(await getInvoiceSummary(adminA)).toEqual({ unpaid: 0, paid: 1, expired: 0 });
  });

  it("roles other than finance_admin are refused the invoice list", async () => {
    const { a, mA } = await twoCampuses();
    await expect(listInstitutionInvoices(mA.ctx)).rejects.toMatchObject({ status: 403 });
    const academic = await seedUser(a.inst.id, "academic_admin");
    await expect(listInstitutionInvoices(academic)).rejects.toMatchObject({ status: 403 });
  });

  it("student A cannot take a class of institution B (404)", async () => {
    const { mA, kB } = await twoCampuses();
    await expect(enrollInClass(mA.ctx, kB.id)).rejects.toMatchObject({
      code: "class_not_found",
      status: 404,
    });
    expect(await dbAdmin.select().from(enrollmentItems)).toHaveLength(0);
  });

  it("the student's class list contains only their institution's classes", async () => {
    const { mA } = await twoCampuses();
    const classList = await listClassesForStudent(mA.ctx);
    expect(classList.map((k) => k.code)).toEqual(["MK-A"]);
  });

  it("student A cannot pay institution B's invoice", async () => {
    const { mA, tB } = await twoCampuses();
    await expect(startPayment(mA.ctx, tB.id)).rejects.toMatchObject({ status: 404 });
  });

  it("a student cannot pay ANOTHER STUDENT's invoice in the same institution", async () => {
    const { a, tA } = await twoCampuses();
    const other = await seedStudent(a.inst.id, "A002");
    await expect(startPayment(other.ctx, tA.id)).rejects.toMatchObject({ status: 404 });
  });

  it("academic admin A cannot modify/delete institution B's class", async () => {
    const { a, kB } = await twoCampuses();
    const adminA = await seedUser(a.inst.id, "academic_admin");
    const input = {
      semesterId: a.sem.id, code: "X", courseName: "X", credits: 3, quota: 10,
      weekday: "monday" as const, startTime: "08:00", endTime: "10:00",
    };
    await expect(updateClass(adminA, kB.id, input)).rejects.toMatchObject({ status: 404 });
    await expect(deleteClass(adminA, kB.id)).rejects.toMatchObject({ status: 409 });
    // B's class is still intact and unchanged.
    const [intact] = await dbAdmin.select().from(classes).where(eq(classes.id, kB.id));
    expect(intact).toMatchObject({ code: "MK-B", quota: 30 });
  });

  it("academic admin A cannot create a class/period in institution B's semester", async () => {
    const { a, b } = await twoCampuses();
    const adminA = await seedUser(a.inst.id, "academic_admin");
    await expect(
      createClass(adminA, {
        semesterId: b.sem.id, code: "Z", courseName: "Z", credits: 3, quota: 10,
        weekday: "monday", startTime: "08:00", endTime: "10:00",
      }),
    ).rejects.toMatchObject({ code: "semester_not_found" });
    await expect(
      savePeriod(adminA, { semesterId: b.sem.id, startsAt: new Date(), endsAt: new Date(Date.now() + 1e6) }),
    ).rejects.toMatchObject({ code: "semester_not_found" });
  });
});

describe("isolation at the database level (composite FK)", () => {
  it("institution A's invoice cannot point at institution B's student", async () => {
    const { a, mB } = await twoCampuses();
    await expect(
      dbAdmin.insert(invoices).values({
        institutionId: a.inst.id,
        studentId: mB.student.id, // milik B
        semesterId: a.sem.id,
        number: "UKT-LINTAS",
        amount: 1000,
        dueAt: new Date(),
      }),
    ).rejects.toThrow();
  });

  it("institution A's enrollment cannot point at institution B's class", async () => {
    const { a, mA, kB } = await twoCampuses();
    await expect(
      dbAdmin.insert(enrollmentItems).values({
        institutionId: a.inst.id,
        studentId: mA.student.id,
        classId: kB.id, // milik B
      }),
    ).rejects.toThrow();
  });

  it("invoice number is unique within an institution, but may repeat across institutions", async () => {
    const { a, tB } = await twoCampuses();
    expect(tB.number).toBe("UKT-0001"); // same as A: already passed in twoCampuses()
    const m2 = await seedStudent(a.inst.id, "A002");
    await expect(
      seedInvoice(a.inst.id, m2.student.id, a.sem.id, { number: "UKT-0001" }),
    ).rejects.toThrow();
  });
});
