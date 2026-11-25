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

describe("student import: per-row validation", () => {
  it("valid rows go in, problem rows are reported with line number and reason", async () => {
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
    expect(result.failed.map((g) => g.line)).toEqual([3, 4, 5, 6]); // header = line 1
    expect(result.failed.find((g) => g.line === 3)?.message.join()).toMatch(/email/i);
    expect(result.failed.find((g) => g.line === 4)?.message.join()).toMatch(/^nama: /);
    expect(result.failed.find((g) => g.line === 5)?.message.join()).toMatch(/^angkatan: /);
    expect(result.failed.find((g) => g.line === 6)?.message.join()).toMatch(/^ukt: /);
    expect(await dbAdmin.select().from(students)).toHaveLength(1);
  });

  it("duplicate student number/email within the file: the first occurrence goes in, later ones are rejected", async () => {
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

  it("a student number that already exists in this institution is rejected, without overwriting old data", async () => {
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

  it("the same student number in ANOTHER institution is not a conflict", async () => {
    const { operator } = await setup();
    const other = await seedCampus("ITBH");
    await seedStudent(other.inst.id, "S001");
    const result = await importStudents(
      operator,
      await readCsvFile("m.csv", csv("S001,Ani,ani@contoh.test,Informatika,2026,4500000")),
    );
    expect(result.succeeded).toBe(1);
  });

  it("the bundled sample file yields 5 successes and 6 failures", async () => {
    const { operator } = await setup();
    // Student number 2026001 on the last row of the sample already exists in the seed; here we create it first.
    await seedStudent(operator.institutionId, "2026001");
    const content = readFileSync("public/samples/import-students.csv");
    const result = await importStudents(operator, await readCsvFile("import-students.csv", content));
    expect(result.succeeded).toBe(5);
    expect(result.failed).toHaveLength(6);
  });
});

describe("student import: the result immediately joins the UKT and enrollment flow", () => {
  it("creates the account, student, and current-semester UKT invoice", async () => {
    const { sem, operator } = await setup();
    const result = await importStudents(
      operator,
      await readCsvFile("m.csv", csv("S001,Ani Lestari,ani@contoh.test,Informatika,2026,4500000")),
    );

    const [t] = await dbAdmin.select().from(invoices);
    expect(t).toMatchObject({ amount: 4_500_000, status: "unpaid", semesterId: sem.id });
    expect(t.number).toContain("S001");

    // The account can log in with the temporary password; only the hash is stored.
    const cred = result.credentials[0];
    const [u] = await dbAdmin.select().from(users).where(eq(users.email, "ani@contoh.test"));
    expect(u.passwordHash).not.toContain(cred.temporaryPassword);
    expect(await bcrypt.compare(cred.temporaryPassword, u.passwordHash)).toBe(true);
    expect(u.role).toBe("student");
  });

  it("imported students stay locked until UKT is paid (rule C1 applies)", async () => {
    const { operator, inst } = await setup();
    await importStudents(operator, await readCsvFile("m.csv", csv("S001,Ani,ani@contoh.test,Informatika,2026,4500000")));
    const [u] = await dbAdmin.select().from(users).where(eq(users.email, "ani@contoh.test"));

    const access = await getEnrollmentAccess({ institutionId: inst.id, userId: u.id, role: "student" });
    expect(access.open).toBe(false);
    expect(access.reason).toBe("unpaid");
  });

  it("created in the operator's institution, not another one", async () => {
    const { operator, inst } = await setup();
    await seedCampus("ITBH");
    await importStudents(operator, await readCsvFile("m.csv", csv("S001,Ani,ani@contoh.test,Informatika,2026,4500000")));
    const [m] = await dbAdmin.select().from(students);
    expect(m.institutionId).toBe(inst.id);
  });

  it("only the operator may import", async () => {
    const { inst } = await setup();
    const finance = await seedUser(inst.id, "finance_admin");
    await expect(
      importStudents(finance, await readCsvFile("m.csv", csv("S001,Ani,ani@contoh.test,Informatika,2026,4500000"))),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("no current semester -> rejected with a clear message", async () => {
    const { operator, sem } = await setup();
    await dbAdmin.execute(sql`UPDATE semesters SET is_current = false WHERE id = ${sem.id}`);
    await expect(
      importStudents(operator, await readCsvFile("m.csv", csv("S001,Ani,ani@contoh.test,Informatika,2026,4500000"))),
    ).rejects.toMatchObject({ code: "no_semester" });
  });
});

describe("readCsvFile", () => {
  it("accepts headers with different case/aliases and a BOM", async () => {
    const rows = await readCsvFile(
      "m.csv",
      Buffer.from("﻿NIM,Nama Lengkap,Email,Program Studi,Angkatan,Jumlah UKT\nS1,Ani,a@b.co,IF,2026,100000\n"),
    );
    expect(rows[0].data).toMatchObject({ nim: "S1", nama_lengkap: "Ani", program_studi: "IF", jumlah_ukt: "100000" });
  });

  it("rejects an Excel (.xlsx) file: only CSV is supported", async () => {
    await expect(readCsvFile("m.xlsx", Buffer.from("PK"))).rejects.toMatchObject({
      code: "unsupported_format",
      status: 415,
    });
  });

  it("rejects formats other than csv, an empty file, and too many rows", async () => {
    await expect(readCsvFile("m.pdf", Buffer.from("x"))).rejects.toMatchObject({ code: "unsupported_format" });
    await expect(readCsvFile("m.csv", Buffer.from("nim,nama\n"))).rejects.toMatchObject({ code: "empty_file" });
    const tooMany = Array.from({ length: 501 }, (_, i) => `S${i},A,a${i}@b.co,IF,2026,100000`).join("\n");
    await expect(readCsvFile("m.csv", csv(tooMany))).rejects.toMatchObject({ code: "too_many_rows" });
  });
});
