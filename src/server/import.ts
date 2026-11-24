import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { and, eq, inArray } from "drizzle-orm";
import ExcelJS from "exceljs";
import Papa from "papaparse";
import { z } from "zod";
import { db } from "@/db/client";
import { mahasiswa, semester, tagihan, users } from "@/db/schema";
import { AppError, requireRole, type Ctx } from "./core";

export const IMPORT_MAKS_BARIS = 500;

const rowSchema = z.object({
  nim: z.string().trim().regex(/^[A-Za-z0-9.-]{3,20}$/, "NIM harus 3–20 karakter (huruf, angka, titik, strip)."),
  nama: z.string().trim().min(2, "Nama minimal 2 karakter.").max(120, "Nama maksimal 120 karakter."),
  email: z.string().trim().toLowerCase().email("Format email tidak valid.").max(120),
  prodi: z.string().trim().min(2, "Prodi wajib diisi.").max(80),
  angkatan: z.coerce
    .number({ error: "Angkatan harus angka." })
    .int("Angkatan harus bilangan bulat.")
    .min(2000, "Angkatan tidak masuk akal.")
    .max(2100, "Angkatan tidak masuk akal."),
  ukt: z.coerce
    .number({ error: "UKT harus angka (rupiah)." })
    .int("UKT harus bilangan bulat.")
    .min(100_000, "UKT minimal Rp 100.000.")
    .max(100_000_000, "UKT maksimal Rp 100.000.000."),
});

/** Nama kolom yang diterima (huruf kecil, spasi/strip jadi underscore). */
const ALIAS: Record<string, keyof z.input<typeof rowSchema>> = {
  nim: "nim",
  nama: "nama",
  nama_lengkap: "nama",
  email: "email",
  prodi: "prodi",
  program_studi: "prodi",
  angkatan: "angkatan",
  ukt: "ukt",
  jumlah_ukt: "ukt",
  nominal_ukt: "ukt",
};

const normHeader = (h: string) => h.replace(/^﻿/, "").trim().toLowerCase().replace(/[\s-]+/g, "_");

export type BarisMentah = { baris: number; data: Record<string, string> };

/** Membaca CSV atau XLSX menjadi baris mentah. `baris` = nomor baris di file (header = 1). */
export async function bacaFile(nama: string, isi: Buffer): Promise<BarisMentah[]> {
  const lower = nama.toLowerCase();
  let rows: BarisMentah[];

  if (lower.endsWith(".csv")) {
    const parsed = Papa.parse<Record<string, string>>(isi.toString("utf8"), {
      header: true,
      skipEmptyLines: "greedy",
      transformHeader: normHeader,
    });
    rows = parsed.data.map((data, i) => ({ baris: i + 2, data }));
  } else if (lower.endsWith(".xlsx")) {
    const wb = new ExcelJS.Workbook();
    // Buffer Node -> ArrayBuffer murni agar cocok dengan tipe exceljs.
    await wb.xlsx.load(isi.buffer.slice(isi.byteOffset, isi.byteOffset + isi.byteLength) as ArrayBuffer);
    const ws = wb.worksheets[0];
    if (!ws) throw new AppError("file_kosong", "File Excel tidak memiliki sheet.", 422);
    const headers: string[] = [];
    ws.getRow(1).eachCell((cell, col) => (headers[col] = normHeader(cell.text)));
    rows = [];
    ws.eachRow((row, n) => {
      if (n === 1) return;
      const data: Record<string, string> = {};
      headers.forEach((h, col) => {
        if (h) data[h] = row.getCell(col).text.trim();
      });
      if (Object.values(data).some((v) => v !== "")) rows.push({ baris: n, data });
    });
  } else {
    throw new AppError("format_tidak_didukung", "Format file harus .csv atau .xlsx.", 415);
  }

  if (rows.length === 0) throw new AppError("file_kosong", "File tidak berisi data.", 422);
  if (rows.length > IMPORT_MAKS_BARIS) {
    throw new AppError("terlalu_banyak_baris", `Maksimal ${IMPORT_MAKS_BARIS} baris per import.`, 422);
  }
  return rows;
}

export type ImportError = { baris: number; nim: string; pesan: string[] };
export type ImportHasil = {
  total: number;
  berhasil: number;
  gagal: ImportError[];
  /** Kata sandi sementara: hanya dikembalikan sekali, tidak disimpan dalam bentuk asli. */
  kredensial: { nim: string; nama: string; email: string; passwordSementara: string }[];
};

const passwordSementara = () => randomBytes(9).toString("base64url"); // 72 bit acak

/**
 * Impor mahasiswa. Validasi PER BARIS: baris valid tetap masuk (dalam satu
 * transaksi), baris bermasalah dilaporkan beserta alasannya. Setiap
 * mahasiswa langsung mendapat akun dan tagihan UKT semester berjalan.
 */
export async function importMahasiswa(ctx: Ctx, rows: BarisMentah[]): Promise<ImportHasil> {
  requireRole(ctx, "operator");

  const [sem] = await db
    .select()
    .from(semester)
    .where(and(eq(semester.institusiId, ctx.institusiId), eq(semester.isBerjalan, true)));
  if (!sem) {
    throw new AppError("tidak_ada_semester", "Belum ada semester berjalan; tagihan UKT tidak bisa dibuat.", 422);
  }

  // 1. Validasi bentuk per baris
  const gagal: ImportError[] = [];
  const valid: { baris: number; v: z.output<typeof rowSchema> }[] = [];

  for (const { baris, data } of rows) {
    const mapped: Record<string, string> = {};
    for (const [h, val] of Object.entries(data)) if (ALIAS[h]) mapped[ALIAS[h]] = val ?? "";
    const parsed = rowSchema.safeParse(mapped);
    if (!parsed.success) {
      gagal.push({
        baris,
        nim: (mapped.nim ?? "").slice(0, 20),
        pesan: [...new Set(parsed.error.issues.map((i) => `${String(i.path[0])}: ${i.message}`))],
      });
    } else valid.push({ baris, v: parsed.data });
  }

  // 2. Duplikat di dalam file
  const lihatNim = new Map<string, number>();
  const lihatEmail = new Map<string, number>();
  const unik: typeof valid = [];
  for (const r of valid) {
    const pesan: string[] = [];
    const nimLama = lihatNim.get(r.v.nim);
    const emailLama = lihatEmail.get(r.v.email);
    if (nimLama) pesan.push(`nim: duplikat dengan baris ${nimLama}.`);
    if (emailLama) pesan.push(`email: duplikat dengan baris ${emailLama}.`);
    if (pesan.length) gagal.push({ baris: r.baris, nim: r.v.nim, pesan });
    else {
      lihatNim.set(r.v.nim, r.baris);
      lihatEmail.set(r.v.email, r.baris);
      unik.push(r);
    }
  }

  // 3. Konflik dengan data yang sudah ada (NIM per institusi, email global)
  const nims = unik.map((r) => r.v.nim);
  const emails = unik.map((r) => r.v.email);
  const [nimAda, emailAda] = unik.length
    ? await Promise.all([
        db
          .select({ nim: mahasiswa.nim })
          .from(mahasiswa)
          .where(and(eq(mahasiswa.institusiId, ctx.institusiId), inArray(mahasiswa.nim, nims))),
        db.select({ email: users.email }).from(users).where(inArray(users.email, emails)),
      ])
    : [[], []];
  const nimSet = new Set(nimAda.map((r) => r.nim));
  const emailSet = new Set(emailAda.map((r) => r.email));

  const diterima: typeof unik = [];
  for (const r of unik) {
    const pesan: string[] = [];
    if (nimSet.has(r.v.nim)) pesan.push("nim: sudah terdaftar di institusi ini.");
    if (emailSet.has(r.v.email)) pesan.push("email: sudah terdaftar.");
    if (pesan.length) gagal.push({ baris: r.baris, nim: r.v.nim, pesan });
    else diterima.push(r);
  }

  // 4. Simpan baris yang lolos, atomik
  const kredensial: ImportHasil["kredensial"] = [];
  if (diterima.length > 0) {
    // Kata sandi sementara acak berentropi tinggi, jadi cost bcrypt 8 sudah memadai
    // dan menjaga waktu import tetap singkat.
    const akun = await Promise.all(
      diterima.map(async ({ v }) => {
        const pw = passwordSementara();
        return { v, pw, hash: await bcrypt.hash(pw, 8) };
      }),
    );

    try {
      await db.transaction(async (tx) => {
        const userRows = await tx
          .insert(users)
          .values(
            akun.map((a) => ({
              institusiId: ctx.institusiId,
              role: "mahasiswa" as const,
              email: a.v.email,
              nama: a.v.nama,
              passwordHash: a.hash,
            })),
          )
          .returning({ id: users.id, email: users.email });
        const userByEmail = new Map(userRows.map((u) => [u.email, u.id]));

        const mhsRows = await tx
          .insert(mahasiswa)
          .values(
            akun.map((a) => ({
              institusiId: ctx.institusiId,
              userId: userByEmail.get(a.v.email)!,
              nim: a.v.nim,
              nama: a.v.nama,
              email: a.v.email,
              prodi: a.v.prodi,
              angkatan: a.v.angkatan,
            })),
          )
          .returning({ id: mahasiswa.id, nim: mahasiswa.nim });
        const mhsByNim = new Map(mhsRows.map((m) => [m.nim, m.id]));

        const jatuhTempo = new Date(Date.now() + 14 * 86_400_000);
        await tx.insert(tagihan).values(
          akun.map((a) => ({
            institusiId: ctx.institusiId,
            mahasiswaId: mhsByNim.get(a.v.nim)!,
            semesterId: sem.id,
            nomor: `UKT-${sem.kode}-${a.v.nim}`,
            jumlah: a.v.ukt,
            jatuhTempo,
          })),
        );
      });
    } catch (e) {
      // Balapan dengan import lain yang memasukkan NIM/email yang sama.
      if ((e as { code?: string }).code === "23505" || (e as { cause?: { code?: string } }).cause?.code === "23505") {
        throw new AppError("konflik", "Data berubah saat diproses (duplikat). Ulangi import.", 409);
      }
      throw e;
    }

    for (const a of akun) {
      kredensial.push({ nim: a.v.nim, nama: a.v.nama, email: a.v.email, passwordSementara: a.pw });
    }
  }

  gagal.sort((a, b) => a.baris - b.baris);
  return { total: rows.length, berhasil: diterima.length, gagal, kredensial };
}
