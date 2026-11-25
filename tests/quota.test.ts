import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { dbAdmin } from "@/db/admin";
import { classes, enrollmentItems } from "@/db/schema";
import { updateClass } from "@/server/academic";
import { enrollInClass, dropClass } from "@/server/enrollment";
import {
  seedCampus,
  seedClass,
  seedStudent,
  seedInvoice,
  seedUser,
  resetDb,
} from "./helpers";

async function paidStudent(instId: string, semId: string) {
  const m = await seedStudent(instId);
  await seedInvoice(instId, m.student.id, semId, { status: "paid" });
  return m.ctx;
}

async function readClassState(classId: string) {
  const [k] = await dbAdmin.select().from(classes).where(eq(classes.id, classId));
  const participants = await dbAdmin.select().from(enrollmentItems).where(eq(enrollmentItems.classId, classId));
  return { enrolledCount: k.enrolledCount, quota: k.quota, actualParticipants: participants.length };
}

beforeEach(resetDb);

describe("class quota must never be exceeded", () => {
  it("25 students compete for 5 seats in parallel: exactly 5 succeed", async () => {
    const { inst, sem } = await seedCampus("UCD");
    const k = await seedClass(inst.id, sem.id, { quota: 5 });
    const ctxs = await Promise.all(Array.from({ length: 25 }, () => paidStudent(inst.id, sem.id)));

    const result = await Promise.allSettled(ctxs.map((c) => enrollInClass(c, k.id)));

    expect(result.filter((h) => h.status === "fulfilled")).toHaveLength(5);
    const failed = result.filter((h) => h.status === "rejected") as PromiseRejectedResult[];
    expect(failed.every((g) => g.reason.code === "class_full")).toBe(true);
    expect(await readClassState(k.id)).toEqual({ enrolledCount: 5, quota: 5, actualParticipants: 5 });
  });

  it("quota 1, two students at once: only one gets it", async () => {
    const { inst, sem } = await seedCampus("UCD");
    const k = await seedClass(inst.id, sem.id, { quota: 1 });
    const [a, b] = await Promise.all([paidStudent(inst.id, sem.id), paidStudent(inst.id, sem.id)]);

    const result = await Promise.allSettled([enrollInClass(a, k.id), enrollInClass(b, k.id)]);

    expect(result.filter((h) => h.status === "fulfilled")).toHaveLength(1);
    expect(await readClassState(k.id)).toEqual({ enrolledCount: 1, quota: 1, actualParticipants: 1 });
  });

  it("double click by the same student: only one enrollment row and quota rises by 1", async () => {
    const { inst, sem } = await seedCampus("UCD");
    const k = await seedClass(inst.id, sem.id, { quota: 5 });
    const ctx = await paidStudent(inst.id, sem.id);

    const result = await Promise.allSettled([
      enrollInClass(ctx, k.id),
      enrollInClass(ctx, k.id),
      enrollInClass(ctx, k.id),
    ]);

    expect(result.filter((h) => h.status === "fulfilled")).toHaveLength(1);
    expect(await readClassState(k.id)).toEqual({ enrolledCount: 1, quota: 5, actualParticipants: 1 });
  });

  it("a full class is rejected, and the slot is available again after someone drops", async () => {
    const { inst, sem } = await seedCampus("UCD");
    const k = await seedClass(inst.id, sem.id, { quota: 1 });
    const a = await paidStudent(inst.id, sem.id);
    const b = await paidStudent(inst.id, sem.id);

    await enrollInClass(a, k.id);
    await expect(enrollInClass(b, k.id)).rejects.toMatchObject({ code: "class_full" });

    await dropClass(a, k.id);
    await enrollInClass(b, k.id);
    expect(await readClassState(k.id)).toEqual({ enrolledCount: 1, quota: 1, actualParticipants: 1 });
  });

  it("a failure because the class is full leaves no enrollment row (transaction rolled back)", async () => {
    const { inst, sem } = await seedCampus("UCD");
    const k = await seedClass(inst.id, sem.id, { quota: 1 });
    const a = await paidStudent(inst.id, sem.id);
    const b = await paidStudent(inst.id, sem.id);
    await enrollInClass(a, k.id);
    await expect(enrollInClass(b, k.id)).rejects.toBeDefined();
    expect((await readClassState(k.id)).actualParticipants).toBe(1);
  });

  it("the database itself rejects enrolled > quota (CHECK constraint)", async () => {
    const { inst, sem } = await seedCampus("UCD");
    const k = await seedClass(inst.id, sem.id, { quota: 2 });
    await expect(
      dbAdmin.execute(sql`UPDATE kelas SET terisi = 3 WHERE id = ${k.id}`),
    ).rejects.toThrow();
  });

  it("the admin cannot lower the quota below the participant count", async () => {
    const { inst, sem } = await seedCampus("UCD");
    const k = await seedClass(inst.id, sem.id, { quota: 5, code: "MK-1" });
    for (let i = 0; i < 3; i++) await enrollInClass(await paidStudent(inst.id, sem.id), k.id);
    const admin = await seedUser(inst.id, "academic_admin");

    const input = {
      semesterId: sem.id, code: "MK-1", courseName: "X", credits: 3, quota: 2,
      weekday: "monday" as const, startTime: "08:00", endTime: "10:00",
    };
    await expect(updateClass(admin, k.id, input)).rejects.toMatchObject({
      code: "quota_below_participants",
    });
    await updateClass(admin, k.id, { ...input, quota: 3 }); // equal to participants -> allowed
  });
});
