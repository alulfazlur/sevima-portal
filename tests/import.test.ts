import { readFileSync } from "node:fs";
import bcrypt from "bcryptjs";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { dbAdmin } from "@/db/admin";
import { students, invoices, users } from "@/db/schema";
import { readCsvFile, importStudents } from "@/server/import";
import { getEnrollmentAccess } from "@/server/enrollment";
import { seedCampus, seedStudent, seedUser, resetDb } from "./helpers";

const csv = (content: string) => Buffer.from(`nim,nama,email,prodi,angkatan,ukt\n${content}\n`);

async function setup() {
  const k = await seedCampus("UCD");
  const operator = await seedUser(k.inst.id, "operator");
  return { ...k, operator };
}

beforeEach(resetDb);

describe("import mahasiswa: validasi per baris", () => {
  it("baris valid masuk, baris bermasalah dilaporkan dengan nomor baris dan alasan", async () => {
    const { operator } = await setup();
    const rows = await readCsvFile(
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

    const result = await importStudents(operator, rows);

    expect(result.total).toBe(5);
    expect(result.succeeded).toBe(1);
    expect(result.failed.map((g) => g.line)).toEqual([3, 4, 5, 6]); // header = baris 1
    expect(result.failed.find((g) => g.line === 3)?.message.join()).toMatch(/email/i);
    expect(result.failed.find((g) => g.line === 4)?.message.join()).toMatch(/nama/i);
    expect(result.failed.find((g) => g.line === 5)?.message.join()).toMatch(/angkatan/i);
    expect(result.failed.find((g) => g.line === 6)?.message.join()).toMatch(/ukt/i);
    expect(await dbAdmin.select().from(students)).toHaveLength(1);
  });

  it("duplikat NIM/email di dalam file: kemunculan pertama masuk, berikutnya ditolak", async () => {
    const { operator } = await setup();
    const rows = await readCsvFile(
      "m.csv",
      csv(
        [
          "S001,Ani,ani@contoh.test,Informatika,2026,4500000",
          "S001,Ani Dobel,lain@contoh.test,Informatika,2026,4500000",
          "S002,Budi,ani@contoh.test,Informatika,2026,4500000",
        ].join("\n"),
      ),
    );
    const result = await importStudents(operator, rows);
    expect(result.succeeded).toBe(1);
    expect(result.failed.map((g) => g.line)).toEqual([3, 4]);
  });

  it("NIM yang sudah ada di institusi ini ditolak, tanpa menimpa data lama", async () => {
    const { inst, operator } = await setup();
    await seedStudent(inst.id, "S001");
    const result = await importStudents(
      operator,
      await readCsvFile("m.csv", csv("S001,Nama Baru,baru@contoh.test,Informatika,2026,4500000")),
    );
    expect(result.succeeded).toBe(0);
    expect(result.failed[0].message.join()).toMatch(/sudah terdaftar/i);
    const [m] = await dbAdmin.select().from(students).where(eq(students.studentNumber, "S001"));
    expect(m.name).not.toBe("Nama Baru");
  });

  it("NIM yang sama di institusi LAIN tidak dianggap konflik", async () => {
    const { operator } = await setup();
    const other = await seedCampus("ITBH");
    await seedStudent(other.inst.id, "S001");
    const result = await importStudents(
      operator,
      await readCsvFile("m.csv", csv("S001,Ani,ani@contoh.test,Informatika,2026,4500000")),
    );
    expect(result.succeeded).toBe(1);
  });

  it("file contoh yang disertakan menghasilkan 5 berhasil dan 6 gagal", async () => {
    const { operator } = await setup();
    // NIM 2026001 pada baris terakhir contoh sudah ada di seed; di sini kita buat dulu.
    await seedStudent(operator.institutionId, "2026001");
    const content = readFileSync("public/samples/import-students.csv");
    const result = await importStudents(operator, await readCsvFile("import-students.csv", content));
    expect(result.succeeded).toBe(5);
    expect(result.failed).toHaveLength(6);
  });
});

describe("import mahasiswa: hasilnya langsung ikut alur UKT dan KRS", () => {
  it("membuat akun, mahasiswa, dan tagihan UKT semester berjalan", async () => {
    const { sem, operator } = await setup();
    const result = await importStudents(
      operator,
      await readCsvFile("m.csv", csv("S001,Ani Lestari,ani@contoh.test,Informatika,2026,4500000")),
    );

    const [t] = await dbAdmin.select().from(invoices);
    expect(t).toMatchObject({ amount: 4_500_000, status: "unpaid", semesterId: sem.id });
    expect(t.number).toContain("S001");

    // Akun bisa login memakai kata sandi sementara; yang tersimpan hanya hash.
    const cred = result.credentials[0];
    const [u] = await dbAdmin.select().from(users).where(eq(users.email, "ani@contoh.test"));
    expect(u.passwordHash).not.toContain(cred.temporaryPassword);
    expect(await bcrypt.compare(cred.temporaryPassword, u.passwordHash)).toBe(true);
    expect(u.role).toBe("student");
  });

  it("mahasiswa hasil import terkunci sampai UKT lunas (aturan C1 berlaku)", async () => {
    const { operator, inst } = await setup();
    await importStudents(operator, await readCsvFile("m.csv", csv("S001,Ani,ani@contoh.test,Informatika,2026,4500000")));
    const [u] = await dbAdmin.select().from(users).where(eq(users.email, "ani@contoh.test"));

    const access = await getEnrollmentAccess({ institutionId: inst.id, userId: u.id, role: "student" });
    expect(access.open).toBe(false);
    expect(access.reason).toBe("unpaid");
  });

  it("dibuat di institusi operator, bukan institusi lain", async () => {
    const { operator, inst } = await setup();
    await seedCampus("ITBH");
    await importStudents(operator, await readCsvFile("m.csv", csv("S001,Ani,ani@contoh.test,Informatika,2026,4500000")));
    const [m] = await dbAdmin.select().from(students);
    expect(m.institutionId).toBe(inst.id);
  });

  it("hanya operator yang boleh mengimpor", async () => {
    const { inst } = await setup();
    const finance = await seedUser(inst.id, "finance_admin");
    await expect(
      importStudents(finance, await readCsvFile("m.csv", csv("S001,Ani,ani@contoh.test,Informatika,2026,4500000"))),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("tanpa semester berjalan -> ditolak dengan pesan jelas", async () => {
    const { operator, sem } = await setup();
    await dbAdmin.execute(sql`UPDATE semesters SET is_current = false WHERE id = ${sem.id}`);
    await expect(
      importStudents(operator, await readCsvFile("m.csv", csv("S001,Ani,ani@contoh.test,Informatika,2026,4500000"))),
    ).rejects.toMatchObject({ code: "no_semester" });
  });
});

describe("readCsvFile", () => {
  it("menerima header berbeda huruf/alias dan BOM", async () => {
    const rows = await readCsvFile(
      "m.csv",
      Buffer.from("﻿NIM,Nama Lengkap,Email,Program Studi,Angkatan,Jumlah UKT\nS1,Ani,a@b.co,IF,2026,100000\n"),
    );
    expect(rows[0].data).toMatchObject({ nim: "S1", nama_lengkap: "Ani", program_studi: "IF", jumlah_ukt: "100000" });
  });

  it("menolak file Excel (.xlsx): hanya CSV yang didukung", async () => {
    await expect(readCsvFile("m.xlsx", Buffer.from("PK"))).rejects.toMatchObject({
      code: "unsupported_format",
      status: 415,
    });
  });

  it("menolak format selain csv, file kosong, dan terlalu banyak baris", async () => {
    await expect(readCsvFile("m.pdf", Buffer.from("x"))).rejects.toMatchObject({ code: "unsupported_format" });
    await expect(readCsvFile("m.csv", Buffer.from("nim,nama\n"))).rejects.toMatchObject({ code: "empty_file" });
    const tooMany = Array.from({ length: 501 }, (_, i) => `S${i},A,a${i}@b.co,IF,2026,100000`).join("\n");
    await expect(readCsvFile("m.csv", csv(tooMany))).rejects.toMatchObject({ code: "too_many_rows" });
  });
});
