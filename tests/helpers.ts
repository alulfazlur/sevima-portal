import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { dbAdmin } from "@/db/admin";
import {
  institutions,
  classes,
  students,
  enrollmentPeriods,
  semesters,
  invoices,
  users,
} from "@/db/schema";
import type { Ctx, Role } from "@/server/core";
import { signPayload } from "@/server/webhook";

export async function resetDb() {
  await dbAdmin.execute(sql`
    TRUNCATE webhook_events, enrollment_items, api_keys, invoices, classes, enrollment_periods,
             students, semesters, users, institutions RESTART IDENTITY CASCADE
  `);
}

export async function seedInstitution(code: string) {
  const secret = `secret-${code}-${randomUUID()}`;
  const [row] = await dbAdmin
    .insert(institutions)
    .values({ code, name: `Kampus ${code}`, hmacSecret: secret })
    .returning();
  return { ...row, secret };
}

export async function seedSemester(institutionId: string, current = true) {
  const [row] = await dbAdmin
    .insert(semesters)
    .values({
      institutionId,
      code: `S-${randomUUID().slice(0, 6)}`,
      name: "Ganjil 2026/2027",
      isCurrent: current,
    })
    .returning();
  return row;
}

const DAY_MS = 86_400_000;

export async function seedPeriod(
  institutionId: string,
  semesterId: string,
  status: "buka" | "belum" | "tutup" = "buka",
) {
  const now = Date.now();
  const [startsAt, endsAt] =
    status === "buka"
      ? [now - DAY_MS, now + DAY_MS]
      : status === "belum"
        ? [now + DAY_MS, now + 2 * DAY_MS]
        : [now - 2 * DAY_MS, now - DAY_MS];
  const [row] = await dbAdmin
    .insert(enrollmentPeriods)
    .values({ institutionId, semesterId, startsAt: new Date(startsAt), endsAt: new Date(endsAt) })
    .returning();
  return row;
}

export async function seedUser(institutionId: string, role: Role): Promise<Ctx> {
  const [u] = await dbAdmin
    .insert(users)
    .values({
      institutionId,
      role,
      email: `${role}-${randomUUID()}@test.local`,
      name: `Test ${role}`,
      passwordHash: "x",
    })
    .returning();
  return { institutionId, userId: u.id, role };
}

export async function seedStudent(institutionId: string, studentNumber = randomUUID().slice(0, 8)) {
  const ctx = await seedUser(institutionId, "student");
  const [m] = await dbAdmin
    .insert(students)
    .values({
      institutionId,
      userId: ctx.userId,
      studentNumber,
      name: `Mhs ${studentNumber}`,
      email: `${studentNumber}@test.local`,
      studyProgram: "Informatika",
      cohortYear: 2026,
    })
    .returning();
  return { ctx, student: m };
}

export async function seedInvoice(
  institutionId: string,
  studentId: string,
  semesterId: string,
  opts: { number?: string; status?: "unpaid" | "paid" | "expired"; amount?: number } = {},
) {
  const [row] = await dbAdmin
    .insert(invoices)
    .values({
      institutionId,
      studentId,
      semesterId,
      number: opts.number ?? `UKT-${randomUUID().slice(0, 8)}`,
      amount: opts.amount ?? 5_000_000,
      status: opts.status ?? "unpaid",
      dueAt: new Date(Date.now() + 7 * DAY_MS),
    })
    .returning();
  return row;
}

export async function seedClass(
  institutionId: string,
  semesterId: string,
  opts: { code?: string; quota?: number; credits?: number } = {},
) {
  const [row] = await dbAdmin
    .insert(classes)
    .values({
      institutionId,
      semesterId,
      code: opts.code ?? `MK-${randomUUID().slice(0, 6)}`,
      courseName: "Mata Kuliah Uji",
      credits: opts.credits ?? 3,
      quota: opts.quota ?? 30,
      weekday: "monday",
      startTime: "08:00",
      endTime: "10:00",
    })
    .returning();
  return row;
}

/** One complete campus: current semester, open enrollment period, admins, classes. */
export async function seedCampus(code: string, period: "buka" | "belum" | "tutup" = "buka") {
  const inst = await seedInstitution(code);
  const sem = await seedSemester(inst.id);
  const periodRow = await seedPeriod(inst.id, sem.id, period);
  return { inst, sem, periodRow };
}

/** Builds a webhook body + signature the way the gateway does. */
export function buildWebhook(
  secret: string,
  p: {
    institution: string;
    number: string;
    event?: string;
    eventId?: string;
    amount?: number;
  },
) {
  const raw = JSON.stringify({
    event_id: p.eventId ?? `evt_${randomUUID()}`,
    event: p.event ?? "payment.success",
    institution: p.institution,
    invoice_number: p.number,
    ...(p.amount !== undefined ? { amount: p.amount } : {}),
  });
  return { raw, signature: signPayload(secret, raw) };
}
