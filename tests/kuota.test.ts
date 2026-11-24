import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { dbAdmin } from "@/db/admin";
import { kelas, krsItem } from "@/db/schema";
import { ubahKelas } from "@/server/akademik";
import { ambilKelas, batalKelas } from "@/server/krs";
import {
  buatKampus,
  buatKelas,
  buatMahasiswa,
  buatTagihan,
  buatUser,
  resetDb,
} from "./helpers";

async function mahasiswaLunas(instId: string, semId: string) {
  const m = await buatMahasiswa(instId);
  await buatTagihan(instId, m.mahasiswa.id, semId, { status: "lunas" });
  return m.ctx;
}

async function baca(kelasId: string) {
  const [k] = await dbAdmin.select().from(kelas).where(eq(kelas.id, kelasId));
  const peserta = await dbAdmin.select().from(krsItem).where(eq(krsItem.kelasId, kelasId));
  return { terisi: k.terisi, kuota: k.kuota, pesertaRiil: peserta.length };
}

beforeEach(resetDb);

describe("kuota kelas tidak boleh terlampaui", () => {
  it("25 mahasiswa berebut 5 kursi secara paralel: tepat 5 berhasil", async () => {
    const { inst, sem } = await buatKampus("UCD");
    const k = await buatKelas(inst.id, sem.id, { kuota: 5 });
    const ctxs = await Promise.all(Array.from({ length: 25 }, () => mahasiswaLunas(inst.id, sem.id)));

    const hasil = await Promise.allSettled(ctxs.map((c) => ambilKelas(c, k.id)));

    expect(hasil.filter((h) => h.status === "fulfilled")).toHaveLength(5);
    const gagal = hasil.filter((h) => h.status === "rejected") as PromiseRejectedResult[];
    expect(gagal.every((g) => g.reason.code === "kelas_penuh")).toBe(true);
    expect(await baca(k.id)).toEqual({ terisi: 5, kuota: 5, pesertaRiil: 5 });
  });

  it("kuota 1, dua mahasiswa bersamaan: hanya satu yang dapat", async () => {
    const { inst, sem } = await buatKampus("UCD");
    const k = await buatKelas(inst.id, sem.id, { kuota: 1 });
    const [a, b] = await Promise.all([mahasiswaLunas(inst.id, sem.id), mahasiswaLunas(inst.id, sem.id)]);

    const hasil = await Promise.allSettled([ambilKelas(a, k.id), ambilKelas(b, k.id)]);

    expect(hasil.filter((h) => h.status === "fulfilled")).toHaveLength(1);
    expect(await baca(k.id)).toEqual({ terisi: 1, kuota: 1, pesertaRiil: 1 });
  });

  it("klik ganda mahasiswa yang sama: hanya satu baris KRS dan kuota naik 1", async () => {
    const { inst, sem } = await buatKampus("UCD");
    const k = await buatKelas(inst.id, sem.id, { kuota: 5 });
    const ctx = await mahasiswaLunas(inst.id, sem.id);

    const hasil = await Promise.allSettled([
      ambilKelas(ctx, k.id),
      ambilKelas(ctx, k.id),
      ambilKelas(ctx, k.id),
    ]);

    expect(hasil.filter((h) => h.status === "fulfilled")).toHaveLength(1);
    expect(await baca(k.id)).toEqual({ terisi: 1, kuota: 5, pesertaRiil: 1 });
  });

  it("kelas penuh ditolak, dan slot kembali tersedia setelah ada yang membatalkan", async () => {
    const { inst, sem } = await buatKampus("UCD");
    const k = await buatKelas(inst.id, sem.id, { kuota: 1 });
    const a = await mahasiswaLunas(inst.id, sem.id);
    const b = await mahasiswaLunas(inst.id, sem.id);

    await ambilKelas(a, k.id);
    await expect(ambilKelas(b, k.id)).rejects.toMatchObject({ code: "kelas_penuh" });

    await batalKelas(a, k.id);
    await ambilKelas(b, k.id);
    expect(await baca(k.id)).toEqual({ terisi: 1, kuota: 1, pesertaRiil: 1 });
  });

  it("kegagalan karena penuh tidak meninggalkan baris KRS (transaksi di-rollback)", async () => {
    const { inst, sem } = await buatKampus("UCD");
    const k = await buatKelas(inst.id, sem.id, { kuota: 1 });
    const a = await mahasiswaLunas(inst.id, sem.id);
    const b = await mahasiswaLunas(inst.id, sem.id);
    await ambilKelas(a, k.id);
    await expect(ambilKelas(b, k.id)).rejects.toBeDefined();
    expect((await baca(k.id)).pesertaRiil).toBe(1);
  });

  it("database sendiri menolak terisi > kuota (CHECK constraint)", async () => {
    const { inst, sem } = await buatKampus("UCD");
    const k = await buatKelas(inst.id, sem.id, { kuota: 2 });
    await expect(
      dbAdmin.execute(sql`UPDATE kelas SET terisi = 3 WHERE id = ${k.id}`),
    ).rejects.toThrow();
  });

  it("admin tidak bisa menurunkan kuota di bawah jumlah peserta", async () => {
    const { inst, sem } = await buatKampus("UCD");
    const k = await buatKelas(inst.id, sem.id, { kuota: 5, kode: "MK-1" });
    for (let i = 0; i < 3; i++) await ambilKelas(await mahasiswaLunas(inst.id, sem.id), k.id);
    const admin = await buatUser(inst.id, "admin_akademik");

    const input = {
      semesterId: sem.id, kode: "MK-1", mataKuliah: "X", sks: 3, kuota: 2,
      hari: "senin" as const, jamMulai: "08:00", jamSelesai: "10:00",
    };
    await expect(ubahKelas(admin, k.id, input)).rejects.toMatchObject({
      code: "kuota_kurang_dari_peserta",
    });
    await ubahKelas(admin, k.id, { ...input, kuota: 3 }); // sama dengan peserta -> boleh
  });
});
