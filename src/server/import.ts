import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { and, eq, inArray } from "drizzle-orm";
import Papa from "papaparse";
import { z } from "zod";
import { findTakenEmails, withTenant } from "@/db/tenant";
import { students, semesters, invoices, users } from "@/db/schema";
import { AppError, requireRole, type Ctx } from "./core";

export const IMPORT_MAX_ROWS = 500;

const rowSchema = z.object({
  studentNumber: z.string().trim().regex(/^[A-Za-z0-9.-]{3,20}$/, "NIM harus 3–20 karakter (huruf, angka, titik, strip)."),
  name: z.string().trim().min(2, "Nama minimal 2 karakter.").max(120, "Nama maksimal 120 karakter."),
  email: z.string().trim().toLowerCase().email("Format email tidak valid.").max(120),
  studyProgram: z.string().trim().min(2, "Prodi wajib diisi.").max(80),
  cohortYear: z.coerce
    .number({ error: "Angkatan harus angka." })
    .int("Angkatan harus bilangan bulat.")
    .min(2000, "Angkatan tidak masuk akal.")
    .max(2100, "Angkatan tidak masuk akal."),
  tuition: z.coerce
    .number({ error: "UKT harus angka (rupiah)." })
    .int("UKT harus bilangan bulat.")
    .min(100_000, "UKT minimal Rp 100.000.")
    .max(100_000_000, "UKT maksimal Rp 100.000.000."),
});

/** Accepted CSV header names (lowercase, spaces/dashes become underscores) mapped to row fields. */
const ALIAS: Record<string, keyof z.input<typeof rowSchema>> = {
  nim: "studentNumber",
  student_number: "studentNumber",
  nama: "name",
  nama_lengkap: "name",
  name: "name",
  email: "email",
  prodi: "studyProgram",
  program_studi: "studyProgram",
  study_program: "studyProgram",
  angkatan: "cohortYear",
  cohort_year: "cohortYear",
  ukt: "tuition",
  jumlah_ukt: "tuition",
  nominal_ukt: "tuition",
  tuition: "tuition",
};

// User-facing names of the row fields (the CSV headers an operator knows), used in failure reasons.
const FIELD_LABEL: Record<keyof z.input<typeof rowSchema>, string> = {
  studentNumber: "nim",
  name: "nama",
  email: "email",
  studyProgram: "prodi",
  cohortYear: "angkatan",
  tuition: "ukt",
};

const normalizeHeader = (h: string) => h.replace(/^﻿/, "").trim().toLowerCase().replace(/[\s-]+/g, "_");

export type RawRow = { line: number; data: Record<string, string> };

/** Reads CSV into raw rows. `line` = line number in the file (header = 1). */
export async function readCsvFile(name: string, content: Buffer): Promise<RawRow[]> {
  if (!name.toLowerCase().endsWith(".csv")) {
    throw new AppError("unsupported_format", "Format file harus .csv.", 415);
  }

  const parsed = Papa.parse<Record<string, string>>(content.toString("utf8"), {
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: normalizeHeader,
  });
  const rows: RawRow[] = parsed.data.map((data, i) => ({ line: i + 2, data }));

  if (rows.length === 0) throw new AppError("empty_file", "File tidak berisi data.", 422);
  if (rows.length > IMPORT_MAX_ROWS) {
    throw new AppError("too_many_rows", `Maksimal ${IMPORT_MAX_ROWS} baris per import.`, 422);
  }
  return rows;
}

export type ImportError = { line: number; studentNumber: string; message: string[] };
export type ImportResult = {
  total: number;
  succeeded: number;
  failed: ImportError[];
  /** Temporary password: returned only once, not stored in plain form. */
  credentials: { studentNumber: string; name: string; email: string; temporaryPassword: string }[];
};

const generateTempPassword = () => randomBytes(9).toString("base64url"); // 72 bit acak

/**
 * Student import. Validation PER ROW: valid rows still go in (in one
 * transaction), problem rows are reported with the reason. Each
 * student immediately gets an account and a current-semester UKT invoice.
 */
export async function importStudents(ctx: Ctx, rows: RawRow[]): Promise<ImportResult> {
  requireRole(ctx, "operator");

  const [sem] = await withTenant(ctx.institutionId, (tx) =>
    tx
      .select()
      .from(semesters)
      .where(and(eq(semesters.institutionId, ctx.institutionId), eq(semesters.isCurrent, true))),
  );
  if (!sem) {
    throw new AppError("no_semester", "Belum ada semester berjalan; tagihan UKT tidak bisa dibuat.", 422);
  }

  // 1. Per-row shape validation
  const failed: ImportError[] = [];
  const valid: { line: number; v: z.output<typeof rowSchema> }[] = [];

  for (const { line, data } of rows) {
    const mapped: Record<string, string> = {};
    for (const [h, val] of Object.entries(data)) if (ALIAS[h]) mapped[ALIAS[h]] = val ?? "";
    const parsed = rowSchema.safeParse(mapped);
    if (!parsed.success) {
      failed.push({
        line,
        studentNumber: (mapped.studentNumber ?? "").slice(0, 20),
        message: [
          ...new Set(
            parsed.error.issues.map((i) => {
              const field = String(i.path[0]);
              return `${FIELD_LABEL[field as keyof typeof FIELD_LABEL] ?? field}: ${i.message}`;
            }),
          ),
        ],
      });
    } else valid.push({ line, v: parsed.data });
  }

  // 2. Duplicates within the file
  const seenNims = new Map<string, number>();
  const seenEmails = new Map<string, number>();
  const unique: typeof valid = [];
  for (const r of valid) {
    const message: string[] = [];
    const firstNimLine = seenNims.get(r.v.studentNumber);
    const firstEmailLine = seenEmails.get(r.v.email);
    if (firstNimLine) message.push(`nim: duplikat dengan baris ${firstNimLine}.`);
    if (firstEmailLine) message.push(`email: duplikat dengan baris ${firstEmailLine}.`);
    if (message.length) failed.push({ line: r.line, studentNumber: r.v.studentNumber, message });
    else {
      seenNims.set(r.v.studentNumber, r.line);
      seenEmails.set(r.v.email, r.line);
      unique.push(r);
    }
  }

  // 3. Conflicts with existing data (student number per institution, email global)
  const studentNumbers = unique.map((r) => r.v.studentNumber);
  const emails = unique.map((r) => r.v.email);
  const [existingNims, takenEmails] = unique.length
    ? await Promise.all([
        withTenant(ctx.institutionId, (tx) =>
          tx
            .select({ studentNumber: students.studentNumber })
            .from(students)
            .where(and(eq(students.institutionId, ctx.institutionId), inArray(students.studentNumber, studentNumbers))),
        ),
        // users.email is GLOBALLY unique: the cross-institution check goes through a definer function that
        // only returns emails already in use (not data owned by other institutions).
        findTakenEmails(emails),
      ])
    : [[], new Set<string>()];
  const existingNimSet = new Set(existingNims.map((r) => r.studentNumber));

  const accepted: typeof unique = [];
  for (const r of unique) {
    const message: string[] = [];
    if (existingNimSet.has(r.v.studentNumber)) message.push("nim: sudah terdaftar di institusi ini.");
    if (takenEmails.has(r.v.email)) message.push("email: sudah terdaftar.");
    if (message.length) failed.push({ line: r.line, studentNumber: r.v.studentNumber, message });
    else accepted.push(r);
  }

  // 4. Save the rows that pass, atomically
  const credentials: ImportResult["credentials"] = [];
  if (accepted.length > 0) {
    // The temporary password is random with high entropy, so bcrypt cost 8 is enough
    // and keeps import time short.
    const accounts = await Promise.all(
      accepted.map(async ({ v }) => {
        const pw = generateTempPassword();
        return { v, pw, hash: await bcrypt.hash(pw, 8) };
      }),
    );

    try {
      await withTenant(ctx.institutionId, async (tx) => {
        const userRows = await tx
          .insert(users)
          .values(
            accounts.map((a) => ({
              institutionId: ctx.institutionId,
              role: "student" as const,
              email: a.v.email,
              name: a.v.name,
              passwordHash: a.hash,
            })),
          )
          .returning({ id: users.id, email: users.email });
        const userByEmail = new Map(userRows.map((u) => [u.email, u.id]));

        const studentRows = await tx
          .insert(students)
          .values(
            accounts.map((a) => ({
              institutionId: ctx.institutionId,
              userId: userByEmail.get(a.v.email)!,
              studentNumber: a.v.studentNumber,
              name: a.v.name,
              email: a.v.email,
              studyProgram: a.v.studyProgram,
              cohortYear: a.v.cohortYear,
            })),
          )
          .returning({ id: students.id, studentNumber: students.studentNumber });
        const studentIdByNumber = new Map(studentRows.map((m) => [m.studentNumber, m.id]));

        const dueAt = new Date(Date.now() + 14 * 86_400_000);
        await tx.insert(invoices).values(
          accounts.map((a) => ({
            institutionId: ctx.institutionId,
            studentId: studentIdByNumber.get(a.v.studentNumber)!,
            semesterId: sem.id,
            number: `UKT-${sem.code}-${a.v.studentNumber}`,
            amount: a.v.tuition,
            dueAt,
          })),
        );
      });
    } catch (e) {
      // Race with another import inserting the same student number/email.
      if ((e as { code?: string }).code === "23505" || (e as { cause?: { code?: string } }).cause?.code === "23505") {
        throw new AppError("conflict", "Data berubah saat diproses (duplikat). Ulangi import.", 409);
      }
      throw e;
    }

    for (const a of accounts) {
      credentials.push({ studentNumber: a.v.studentNumber, name: a.v.name, email: a.v.email, temporaryPassword: a.pw });
    }
  }

  failed.sort((a, b) => a.line - b.line);
  return { total: rows.length, succeeded: accepted.length, failed, credentials };
}
