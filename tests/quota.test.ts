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

describe("kuota kelas tidak boleh terlampaui", () => {
  it("25 mahasiswa berebut 5 kursi secara paralel: tepat 5 berhasil", async () => {
    const { inst, sem } = await seedCampus("UCD");
    const k = await seedClass(inst.id, sem.id, { quota: 5 });
    const ctxs = await Promise.all(Array.from({ length: 25 }, () => paidStudent(inst.id, sem.id)));

    const result = await Promise.allSettled(ctxs.map((c) => enrollInClass(c, k.id)));

    expect(result.filter((h) => h.status === "fulfilled")).toHaveLength(5);
    const failed = result.filter((h) => h.status === "rejected") as PromiseRejectedResult[];
    expect(failed.every((g) => g.reason.code === "class_full")).toBe(true);
    expect(await readClassState(k.id)).toEqual({ enrolledCount: 5, quota: 5, actualParticipants: 5 });
  });

  it("kuota 1, dua mahasiswa bersamaan: hanya satu yang dapat", async () => {
    const { inst, sem } = await seedCampus("UCD");
    const k = await seedClass(inst.id, sem.id, { quota: 1 });
    const [a, b] = await Promise.all([paidStudent(inst.id, sem.id), paidStudent(inst.id, sem.id)]);

    const result = await Promise.allSettled([enrollInClass(a, k.id), enrollInClass(b, k.id)]);

    expect(result.filter((h) => h.status === "fulfilled")).toHaveLength(1);
    expect(await readClassState(k.id)).toEqual({ enrolledCount: 1, quota: 1, actualParticipants: 1 });
  });

  it("klik ganda mahasiswa yang sama: hanya satu baris KRS dan kuota naik 1", async () => {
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

  it("kelas penuh ditolak, dan slot kembali tersedia setelah ada yang membatalkan", async () => {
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

  it("kegagalan karena penuh tidak meninggalkan baris KRS (transaksi di-rollback)", async () => {
    const { inst, sem } = await seedCampus("UCD");
    const k = await seedClass(inst.id, sem.id, { quota: 1 });
    const a = await paidStudent(inst.id, sem.id);
    const b = await paidStudent(inst.id, sem.id);
    await enrollInClass(a, k.id);
    await expect(enrollInClass(b, k.id)).rejects.toBeDefined();
    expect((await readClassState(k.id)).actualParticipants).toBe(1);
  });

  it("database sendiri menolak terisi > kuota (CHECK constraint)", async () => {
    const { inst, sem } = await seedCampus("UCD");
    const k = await seedClass(inst.id, sem.id, { quota: 2 });
    await expect(
      dbAdmin.execute(sql`UPDATE kelas SET terisi = 3 WHERE id = ${k.id}`),
    ).rejects.toThrow();
  });

  it("admin tidak bisa menurunkan kuota di bawah jumlah peserta", async () => {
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
    await updateClass(admin, k.id, { ...input, quota: 3 }); // sama dengan peserta -> boleh
  });
});
