import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { dbAdmin } from "@/db/admin";
import { kelas, krsItem, tagihan } from "@/db/schema";
import { buatKelas as buatKelasAdmin, hapusKelas, simpanPeriode, ubahKelas } from "@/server/akademik";
import { ambilKelas, daftarKelasMahasiswa } from "@/server/krs";
import { daftarTagihanInstitusi, mulaiPembayaran, ringkasanTagihan } from "@/server/tagihan";
import {
  buatKampus,
  buatKelas,
  buatMahasiswa,
  buatTagihan,
  buatUser,
  resetDb,
} from "./helpers";

async function duaKampus() {
  const a = await buatKampus("UCD");
  const b = await buatKampus("ITBH");
  const mA = await buatMahasiswa(a.inst.id, "A001");
  const mB = await buatMahasiswa(b.inst.id, "B001");
  // Nomor tagihan SAMA di dua institusi (diperbolehkan).
  const tA = await buatTagihan(a.inst.id, mA.mahasiswa.id, a.sem.id, { nomor: "UKT-0001", status: "lunas" });
  const tB = await buatTagihan(b.inst.id, mB.mahasiswa.id, b.sem.id, { nomor: "UKT-0001", status: "lunas" });
  const kA = await buatKelas(a.inst.id, a.sem.id, { kode: "MK-A" });
  const kB = await buatKelas(b.inst.id, b.sem.id, { kode: "MK-B" });
  return { a, b, mA, mB, tA, tB, kA, kB };
}

beforeEach(resetDb);

describe("isolasi data antar-institusi", () => {
  it("admin keuangan hanya melihat tagihan institusinya", async () => {
    const { a, b } = await duaKampus();
    const adminA = await buatUser(a.inst.id, "admin_keuangan");
    const adminB = await buatUser(b.inst.id, "admin_keuangan");

    const listA = await daftarTagihanInstitusi(adminA);
    const listB = await daftarTagihanInstitusi(adminB);

    expect(listA.rows.map((r) => r.nim)).toEqual(["A001"]);
    expect(listB.rows.map((r) => r.nim)).toEqual(["B001"]);
    expect(listA.total).toBe(1);
  });

  it("pencarian dan filter status tidak keluar dari institusi", async () => {
    const { a } = await duaKampus();
    const adminA = await buatUser(a.inst.id, "admin_keuangan");
    // 'B001' adalah NIM milik institusi B: tidak boleh ketemu dari A.
    expect((await daftarTagihanInstitusi(adminA, { q: "B001" })).rows).toHaveLength(0);
    expect((await daftarTagihanInstitusi(adminA, { status: "lunas" })).rows).toHaveLength(1);
  });

  it("ringkasan tagihan dihitung per institusi", async () => {
    const { a } = await duaKampus();
    const adminA = await buatUser(a.inst.id, "admin_keuangan");
    expect(await ringkasanTagihan(adminA)).toEqual({ belum_bayar: 0, lunas: 1, kedaluwarsa: 0 });
  });

  it("role selain admin_keuangan ditolak melihat daftar tagihan", async () => {
    const { a, mA } = await duaKampus();
    await expect(daftarTagihanInstitusi(mA.ctx)).rejects.toMatchObject({ status: 403 });
    const akademik = await buatUser(a.inst.id, "admin_akademik");
    await expect(daftarTagihanInstitusi(akademik)).rejects.toMatchObject({ status: 403 });
  });

  it("mahasiswa A tidak bisa mengambil kelas milik institusi B (404)", async () => {
    const { mA, kB } = await duaKampus();
    await expect(ambilKelas(mA.ctx, kB.id)).rejects.toMatchObject({
      code: "kelas_tidak_ditemukan",
      status: 404,
    });
    expect(await dbAdmin.select().from(krsItem)).toHaveLength(0);
  });

  it("daftar kelas mahasiswa hanya berisi kelas institusinya", async () => {
    const { mA } = await duaKampus();
    const kelasList = await daftarKelasMahasiswa(mA.ctx);
    expect(kelasList.map((k) => k.kode)).toEqual(["MK-A"]);
  });

  it("mahasiswa A tidak bisa membayar tagihan milik institusi B", async () => {
    const { mA, tB } = await duaKampus();
    await expect(mulaiPembayaran(mA.ctx, tB.id)).rejects.toMatchObject({ status: 404 });
  });

  it("mahasiswa tidak bisa membayar tagihan MAHASISWA LAIN di institusi yang sama", async () => {
    const { a, tA } = await duaKampus();
    const lain = await buatMahasiswa(a.inst.id, "A002");
    await expect(mulaiPembayaran(lain.ctx, tA.id)).rejects.toMatchObject({ status: 404 });
  });

  it("admin akademik A tidak bisa mengubah/menghapus kelas institusi B", async () => {
    const { a, kB } = await duaKampus();
    const adminA = await buatUser(a.inst.id, "admin_akademik");
    const input = {
      semesterId: a.sem.id, kode: "X", mataKuliah: "X", sks: 3, kuota: 10,
      hari: "senin" as const, jamMulai: "08:00", jamSelesai: "10:00",
    };
    await expect(ubahKelas(adminA, kB.id, input)).rejects.toMatchObject({ status: 404 });
    await expect(hapusKelas(adminA, kB.id)).rejects.toMatchObject({ status: 409 });
    // Kelas B masih utuh dan tidak berubah.
    const [utuh] = await dbAdmin.select().from(kelas).where(eq(kelas.id, kB.id));
    expect(utuh).toMatchObject({ kode: "MK-B", kuota: 30 });
  });

  it("admin akademik A tidak bisa membuat kelas/periode di semester institusi B", async () => {
    const { a, b } = await duaKampus();
    const adminA = await buatUser(a.inst.id, "admin_akademik");
    await expect(
      buatKelasAdmin(adminA, {
        semesterId: b.sem.id, kode: "Z", mataKuliah: "Z", sks: 3, kuota: 10,
        hari: "senin", jamMulai: "08:00", jamSelesai: "10:00",
      }),
    ).rejects.toMatchObject({ code: "semester_tidak_ditemukan" });
    await expect(
      simpanPeriode(adminA, { semesterId: b.sem.id, mulai: new Date(), selesai: new Date(Date.now() + 1e6) }),
    ).rejects.toMatchObject({ code: "semester_tidak_ditemukan" });
  });
});

describe("isolasi di level database (FK komposit)", () => {
  it("tagihan institusi A tidak bisa menunjuk mahasiswa institusi B", async () => {
    const { a, mB } = await duaKampus();
    await expect(
      dbAdmin.insert(tagihan).values({
        institusiId: a.inst.id,
        mahasiswaId: mB.mahasiswa.id, // milik B
        semesterId: a.sem.id,
        nomor: "UKT-LINTAS",
        jumlah: 1000,
        jatuhTempo: new Date(),
      }),
    ).rejects.toThrow();
  });

  it("KRS institusi A tidak bisa menunjuk kelas institusi B", async () => {
    const { a, mA, kB } = await duaKampus();
    await expect(
      dbAdmin.insert(krsItem).values({
        institusiId: a.inst.id,
        mahasiswaId: mA.mahasiswa.id,
        kelasId: kB.id, // milik B
      }),
    ).rejects.toThrow();
  });

  it("nomor tagihan unik di dalam institusi, tetapi boleh sama antar institusi", async () => {
    const { a, tB } = await duaKampus();
    expect(tB.nomor).toBe("UKT-0001"); // sama dengan A: sudah lolos di duaKampus()
    const m2 = await buatMahasiswa(a.inst.id, "A002");
    await expect(
      buatTagihan(a.inst.id, m2.mahasiswa.id, a.sem.id, { nomor: "UKT-0001" }),
    ).rejects.toThrow();
  });
});
