import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { dbAdmin } from "@/db/admin";
import { kelas, krsItem } from "@/db/schema";
import { updateClass } from "@/server/akademik";
import { enrollInClass, dropClass } from "@/server/krs";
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
  await seedInvoice(instId, m.mahasiswa.id, semId, { status: "lunas" });
  return m.ctx;
}

async function readClassState(kelasId: string) {
  const [k] = await dbAdmin.select().from(kelas).where(eq(kelas.id, kelasId));
  const peserta = await dbAdmin.select().from(krsItem).where(eq(krsItem.kelasId, kelasId));
  return { terisi: k.terisi, kuota: k.kuota, pesertaRiil: peserta.length };
}

beforeEach(resetDb);

describe("kuota kelas tidak boleh terlampaui", () => {
  it("25 mahasiswa berebut 5 kursi secara paralel: tepat 5 berhasil", async () => {
    const { inst, sem } = await seedCampus("UCD");
    const k = await seedClass(inst.id, sem.id, { kuota: 5 });
    const ctxs = await Promise.all(Array.from({ length: 25 }, () => paidStudent(inst.id, sem.id)));

    const hasil = await Promise.allSettled(ctxs.map((c) => enrollInClass(c, k.id)));

    expect(hasil.filter((h) => h.status === "fulfilled")).toHaveLength(5);
    const gagal = hasil.filter((h) => h.status === "rejected") as PromiseRejectedResult[];
    expect(gagal.every((g) => g.reason.code === "kelas_penuh")).toBe(true);
    expect(await readClassState(k.id)).toEqual({ terisi: 5, kuota: 5, pesertaRiil: 5 });
  });

  it("kuota 1, dua mahasiswa bersamaan: hanya satu yang dapat", async () => {
    const { inst, sem } = await seedCampus("UCD");
    const k = await seedClass(inst.id, sem.id, { kuota: 1 });
    const [a, b] = await Promise.all([paidStudent(inst.id, sem.id), paidStudent(inst.id, sem.id)]);

    const hasil = await Promise.allSettled([enrollInClass(a, k.id), enrollInClass(b, k.id)]);

    expect(hasil.filter((h) => h.status === "fulfilled")).toHaveLength(1);
    expect(await readClassState(k.id)).toEqual({ terisi: 1, kuota: 1, pesertaRiil: 1 });
  });

  it("klik ganda mahasiswa yang sama: hanya satu baris KRS dan kuota naik 1", async () => {
    const { inst, sem } = await seedCampus("UCD");
    const k = await seedClass(inst.id, sem.id, { kuota: 5 });
    const ctx = await paidStudent(inst.id, sem.id);

    const hasil = await Promise.allSettled([
      enrollInClass(ctx, k.id),
      enrollInClass(ctx, k.id),
      enrollInClass(ctx, k.id),
    ]);

    expect(hasil.filter((h) => h.status === "fulfilled")).toHaveLength(1);
    expect(await readClassState(k.id)).toEqual({ terisi: 1, kuota: 5, pesertaRiil: 1 });
  });

  it("kelas penuh ditolak, dan slot kembali tersedia setelah ada yang membatalkan", async () => {
    const { inst, sem } = await seedCampus("UCD");
    const k = await seedClass(inst.id, sem.id, { kuota: 1 });
    const a = await paidStudent(inst.id, sem.id);
    const b = await paidStudent(inst.id, sem.id);

    await enrollInClass(a, k.id);
    await expect(enrollInClass(b, k.id)).rejects.toMatchObject({ code: "kelas_penuh" });

    await dropClass(a, k.id);
    await enrollInClass(b, k.id);
    expect(await readClassState(k.id)).toEqual({ terisi: 1, kuota: 1, pesertaRiil: 1 });
  });

  it("kegagalan karena penuh tidak meninggalkan baris KRS (transaksi di-rollback)", async () => {
    const { inst, sem } = await seedCampus("UCD");
    const k = await seedClass(inst.id, sem.id, { kuota: 1 });
    const a = await paidStudent(inst.id, sem.id);
    const b = await paidStudent(inst.id, sem.id);
    await enrollInClass(a, k.id);
    await expect(enrollInClass(b, k.id)).rejects.toBeDefined();
    expect((await readClassState(k.id)).pesertaRiil).toBe(1);
  });

  it("database sendiri menolak terisi > kuota (CHECK constraint)", async () => {
    const { inst, sem } = await seedCampus("UCD");
    const k = await seedClass(inst.id, sem.id, { kuota: 2 });
    await expect(
      dbAdmin.execute(sql`UPDATE kelas SET terisi = 3 WHERE id = ${k.id}`),
    ).rejects.toThrow();
  });

  it("admin tidak bisa menurunkan kuota di bawah jumlah peserta", async () => {
    const { inst, sem } = await seedCampus("UCD");
    const k = await seedClass(inst.id, sem.id, { kuota: 5, kode: "MK-1" });
    for (let i = 0; i < 3; i++) await enrollInClass(await paidStudent(inst.id, sem.id), k.id);
    const admin = await seedUser(inst.id, "admin_akademik");

    const input = {
      semesterId: sem.id, kode: "MK-1", mataKuliah: "X", sks: 3, kuota: 2,
      hari: "senin" as const, jamMulai: "08:00", jamSelesai: "10:00",
    };
    await expect(updateClass(admin, k.id, input)).rejects.toMatchObject({
      code: "kuota_kurang_dari_peserta",
    });
    await updateClass(admin, k.id, { ...input, kuota: 3 }); // sama dengan peserta -> boleh
  });
});
