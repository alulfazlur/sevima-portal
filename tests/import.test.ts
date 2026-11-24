import { readFileSync } from "node:fs";
import bcrypt from "bcryptjs";
import { eq, sql } from "drizzle-orm";
import ExcelJS from "exceljs";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db/client";
import { mahasiswa, tagihan, users } from "@/db/schema";
import { bacaFile, importMahasiswa } from "@/server/import";
import { statusAksesKrs } from "@/server/krs";
import { buatKampus, buatMahasiswa, buatUser, resetDb } from "./helpers";

const csv = (isi: string) => Buffer.from(`nim,nama,email,prodi,angkatan,ukt\n${isi}\n`);

async function setup() {
  const k = await buatKampus("UCD");
  const operator = await buatUser(k.inst.id, "operator");
  return { ...k, operator };
}

beforeEach(resetDb);

describe("import mahasiswa: validasi per baris", () => {
  it("baris valid masuk, baris bermasalah dilaporkan dengan nomor baris dan alasan", async () => {
    const { operator } = await setup();
    const rows = await bacaFile(
      "m.csv",
      csv(
        [
          "S001,Ani Lestari,ani@contoh.test,Informatika,2026,4500000",
          "S002,Budi,email-salah,Informatika,2026,4500000",
          "S003,,tanpa.nama@contoh.test,Informatika,2026,4500000",
          "S004,Dedi Kurnia,dedi@contoh.test,Informatika,1850,4500000",
          "S005,Eka Putri,eka@contoh.test,Informatika,2026,lima juta",
        ].join("\n"),
      ),
    );

    const hasil = await importMahasiswa(operator, rows);

    expect(hasil.total).toBe(5);
    expect(hasil.berhasil).toBe(1);
    expect(hasil.gagal.map((g) => g.baris)).toEqual([3, 4, 5, 6]); // header = baris 1
    expect(hasil.gagal.find((g) => g.baris === 3)?.pesan.join()).toMatch(/email/i);
    expect(hasil.gagal.find((g) => g.baris === 4)?.pesan.join()).toMatch(/nama/i);
    expect(hasil.gagal.find((g) => g.baris === 5)?.pesan.join()).toMatch(/angkatan/i);
    expect(hasil.gagal.find((g) => g.baris === 6)?.pesan.join()).toMatch(/ukt/i);
    expect(await db.select().from(mahasiswa)).toHaveLength(1);
  });

  it("duplikat NIM/email di dalam file: kemunculan pertama masuk, berikutnya ditolak", async () => {
    const { operator } = await setup();
    const rows = await bacaFile(
      "m.csv",
      csv(
        [
          "S001,Ani,ani@contoh.test,Informatika,2026,4500000",
          "S001,Ani Dobel,lain@contoh.test,Informatika,2026,4500000",
          "S002,Budi,ani@contoh.test,Informatika,2026,4500000",
        ].join("\n"),
      ),
    );
    const hasil = await importMahasiswa(operator, rows);
    expect(hasil.berhasil).toBe(1);
    expect(hasil.gagal.map((g) => g.baris)).toEqual([3, 4]);
  });

  it("NIM yang sudah ada di institusi ini ditolak, tanpa menimpa data lama", async () => {
    const { inst, operator } = await setup();
    await buatMahasiswa(inst.id, "S001");
    const hasil = await importMahasiswa(
      operator,
      await bacaFile("m.csv", csv("S001,Nama Baru,baru@contoh.test,Informatika,2026,4500000")),
    );
    expect(hasil.berhasil).toBe(0);
    expect(hasil.gagal[0].pesan.join()).toMatch(/sudah terdaftar/i);
    const [m] = await db.select().from(mahasiswa).where(eq(mahasiswa.nim, "S001"));
    expect(m.nama).not.toBe("Nama Baru");
  });

  it("NIM yang sama di institusi LAIN tidak dianggap konflik", async () => {
    const { operator } = await setup();
    const lain = await buatKampus("ITBH");
    await buatMahasiswa(lain.inst.id, "S001");
    const hasil = await importMahasiswa(
      operator,
      await bacaFile("m.csv", csv("S001,Ani,ani@contoh.test,Informatika,2026,4500000")),
    );
    expect(hasil.berhasil).toBe(1);
  });

  it("file contoh yang disertakan menghasilkan 5 berhasil dan 6 gagal", async () => {
    const { operator } = await setup();
    // NIM 2026001 pada baris terakhir contoh sudah ada di seed; di sini kita buat dulu.
    await buatMahasiswa(operator.institusiId, "2026001");
    const isi = readFileSync("public/samples/import-mahasiswa.csv");
    const hasil = await importMahasiswa(operator, await bacaFile("import-mahasiswa.csv", isi));
    expect(hasil.berhasil).toBe(5);
    expect(hasil.gagal).toHaveLength(6);
  });
});

describe("import mahasiswa: hasilnya langsung ikut alur UKT dan KRS", () => {
  it("membuat akun, mahasiswa, dan tagihan UKT semester berjalan", async () => {
    const { sem, operator } = await setup();
    const hasil = await importMahasiswa(
      operator,
      await bacaFile("m.csv", csv("S001,Ani Lestari,ani@contoh.test,Informatika,2026,4500000")),
    );

    const [t] = await db.select().from(tagihan);
    expect(t).toMatchObject({ jumlah: 4_500_000, status: "belum_bayar", semesterId: sem.id });
    expect(t.nomor).toContain("S001");

    // Akun bisa login memakai kata sandi sementara; yang tersimpan hanya hash.
    const cred = hasil.kredensial[0];
    const [u] = await db.select().from(users).where(eq(users.email, "ani@contoh.test"));
    expect(u.passwordHash).not.toContain(cred.passwordSementara);
    expect(await bcrypt.compare(cred.passwordSementara, u.passwordHash)).toBe(true);
    expect(u.role).toBe("mahasiswa");
  });

  it("mahasiswa hasil import terkunci sampai UKT lunas (aturan C1 berlaku)", async () => {
    const { operator, inst } = await setup();
    await importMahasiswa(operator, await bacaFile("m.csv", csv("S001,Ani,ani@contoh.test,Informatika,2026,4500000")));
    const [u] = await db.select().from(users).where(eq(users.email, "ani@contoh.test"));

    const akses = await statusAksesKrs({ institusiId: inst.id, userId: u.id, role: "mahasiswa" });
    expect(akses.terbuka).toBe(false);
    expect(akses.alasan).toBe("belum_bayar");
  });

  it("dibuat di institusi operator, bukan institusi lain", async () => {
    const { operator, inst } = await setup();
    await buatKampus("ITBH");
    await importMahasiswa(operator, await bacaFile("m.csv", csv("S001,Ani,ani@contoh.test,Informatika,2026,4500000")));
    const [m] = await db.select().from(mahasiswa);
    expect(m.institusiId).toBe(inst.id);
  });

  it("hanya operator yang boleh mengimpor", async () => {
    const { inst } = await setup();
    const keuangan = await buatUser(inst.id, "admin_keuangan");
    await expect(
      importMahasiswa(keuangan, await bacaFile("m.csv", csv("S001,Ani,ani@contoh.test,Informatika,2026,4500000"))),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("tanpa semester berjalan -> ditolak dengan pesan jelas", async () => {
    const { operator, sem } = await setup();
    await db.execute(sql`UPDATE semester SET is_berjalan = false WHERE id = ${sem.id}`);
    await expect(
      importMahasiswa(operator, await bacaFile("m.csv", csv("S001,Ani,ani@contoh.test,Informatika,2026,4500000"))),
    ).rejects.toMatchObject({ code: "tidak_ada_semester" });
  });
});

describe("bacaFile", () => {
  it("menerima header berbeda huruf/alias dan BOM", async () => {
    const rows = await bacaFile(
      "m.csv",
      Buffer.from("﻿NIM,Nama Lengkap,Email,Program Studi,Angkatan,Jumlah UKT\nS1,Ani,a@b.co,IF,2026,100000\n"),
    );
    expect(rows[0].data).toMatchObject({ nim: "S1", nama_lengkap: "Ani", program_studi: "IF", jumlah_ukt: "100000" });
  });

  it("membaca file Excel (.xlsx)", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Mahasiswa");
    ws.addRow(["nim", "nama", "email", "prodi", "angkatan", "ukt"]);
    ws.addRow(["X001", "Wati Susanti", "wati@contoh.test", "Informatika", 2026, 4500000]);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());

    const { operator } = await setup();
    const hasil = await importMahasiswa(operator, await bacaFile("m.xlsx", buf));
    expect(hasil.berhasil).toBe(1);
  });

  it("menolak format selain csv/xlsx, file kosong, dan terlalu banyak baris", async () => {
    await expect(bacaFile("m.pdf", Buffer.from("x"))).rejects.toMatchObject({ code: "format_tidak_didukung" });
    await expect(bacaFile("m.csv", Buffer.from("nim,nama\n"))).rejects.toMatchObject({ code: "file_kosong" });
    const banyak = Array.from({ length: 501 }, (_, i) => `S${i},A,a${i}@b.co,IF,2026,100000`).join("\n");
    await expect(bacaFile("m.csv", csv(banyak))).rejects.toMatchObject({ code: "terlalu_banyak_baris" });
  });
});
