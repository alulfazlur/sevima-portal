import { createHash, randomBytes } from "node:crypto";
import { and, asc, desc, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { apiKeys, kelas, krsItem, mahasiswa, semester, tagihan } from "@/db/schema";
import { AppError, requireRole, type Ctx } from "./core";

const KEY_PREFIX = "mk_";

/** Hash cepat (SHA-256) cukup karena key acak 256-bit, bukan kata sandi buatan manusia. */
export const hashKey = (key: string) => createHash("sha256").update(key).digest("hex");

const namaMitra = z.string().trim().min(2, "Nama mitra minimal 2 karakter.").max(80);

/**
 * Membuat API key untuk satu mitra. Key lengkap dikembalikan SEKALI ini saja;
 * yang disimpan hanya hash dan prefix.
 */
export async function buatApiKey(ctx: Ctx, nama: string) {
  requireRole(ctx, "operator");
  const key = `${KEY_PREFIX}${randomBytes(32).toString("base64url")}`;
  const [row] = await db
    .insert(apiKeys)
    .values({
      institusiId: ctx.institusiId,
      namaMitra: namaMitra.parse(nama),
      prefix: key.slice(0, 11),
      keyHash: hashKey(key),
    })
    .returning({ id: apiKeys.id, prefix: apiKeys.prefix, namaMitra: apiKeys.namaMitra });
  return { ...row, key };
}

export async function daftarApiKey(ctx: Ctx) {
  requireRole(ctx, "operator");
  return db
    .select({
      id: apiKeys.id,
      namaMitra: apiKeys.namaMitra,
      prefix: apiKeys.prefix,
      createdAt: apiKeys.createdAt,
      revokedAt: apiKeys.revokedAt,
      lastUsedAt: apiKeys.lastUsedAt,
    })
    .from(apiKeys)
    .where(eq(apiKeys.institusiId, ctx.institusiId))
    .orderBy(desc(apiKeys.createdAt));
}

export async function cabutApiKey(ctx: Ctx, id: string) {
  requireRole(ctx, "operator");
  const [row] = await db
    .update(apiKeys)
    .set({ revokedAt: new Date() })
    .where(
      and(eq(apiKeys.institusiId, ctx.institusiId), eq(apiKeys.id, id), isNull(apiKeys.revokedAt)),
    )
    .returning({ id: apiKeys.id });
  if (!row) throw new AppError("key_tidak_ditemukan", "API key tidak ditemukan atau sudah dicabut.", 404);
}

/**
 * Mengautentikasi key mitra. Institusi SELALU diambil dari baris key di
 * database; mitra tidak bisa memilih institusi lewat parameter apa pun.
 */
export async function autentikasiApiKey(rawKey: string | null | undefined) {
  if (!rawKey || !rawKey.startsWith(KEY_PREFIX) || rawKey.length > 128) return null;
  const [k] = await db
    .select({ id: apiKeys.id, institusiId: apiKeys.institusiId, revokedAt: apiKeys.revokedAt })
    .from(apiKeys)
    .where(eq(apiKeys.keyHash, hashKey(rawKey)));
  if (!k || k.revokedAt) return null;

  // Catat pemakaian terakhir maksimal 1x/menit agar baca tidak jadi tulis.
  await db
    .update(apiKeys)
    .set({ lastUsedAt: new Date() })
    .where(
      and(
        eq(apiKeys.id, k.id),
        or(isNull(apiKeys.lastUsedAt), sql`${apiKeys.lastUsedAt} < now() - interval '1 minute'`),
      ),
    );
  return { keyId: k.id, institusiId: k.institusiId };
}

export type DataMitra = {
  nim: string;
  nama: string;
  prodi: string;
  angkatan: number;
  semester: string | null;
  ukt: { nomor: string; status: "belum_bayar" | "lunas" | "kedaluwarsa" } | null;
  krs: { totalSks: number; kelas: { kode: string; mataKuliah: string; sks: number }[] };
};

const LIMIT_MAKS = 100;

/**
 * Data untuk mitra: HANYA yang diperlukan (identitas akademik, status UKT,
 * KRS semester berjalan). Email, id internal, jumlah tagihan, dan akun user
 * tidak pernah ikut keluar. Tiga query tetap, tidak N+1.
 */
export async function dataMitra(
  institusiId: string,
  opts: { nim?: string; cursor?: string; limit?: number } = {},
): Promise<{ data: DataMitra[]; nextCursor: string | null }> {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), LIMIT_MAKS);

  const rows = await db
    .select({
      id: mahasiswa.id,
      nim: mahasiswa.nim,
      nama: mahasiswa.nama,
      prodi: mahasiswa.prodi,
      angkatan: mahasiswa.angkatan,
    })
    .from(mahasiswa)
    .where(
      and(
        eq(mahasiswa.institusiId, institusiId),
        opts.nim ? eq(mahasiswa.nim, opts.nim) : undefined,
        opts.cursor ? gt(mahasiswa.nim, opts.cursor) : undefined,
      ),
    )
    .orderBy(asc(mahasiswa.nim))
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);
  if (page.length === 0) return { data: [], nextCursor: null };
  const ids = page.map((r) => r.id);

  const [sem] = await db
    .select()
    .from(semester)
    .where(and(eq(semester.institusiId, institusiId), eq(semester.isBerjalan, true)));

  const tagihanRows = sem
    ? await db
        .select({ mahasiswaId: tagihan.mahasiswaId, nomor: tagihan.nomor, status: tagihan.status })
        .from(tagihan)
        .where(
          and(
            eq(tagihan.institusiId, institusiId),
            eq(tagihan.semesterId, sem.id),
            inArray(tagihan.mahasiswaId, ids),
          ),
        )
    : [];

  const krsRows = sem
    ? await db
        .select({
          mahasiswaId: krsItem.mahasiswaId,
          kode: kelas.kode,
          mataKuliah: kelas.mataKuliah,
          sks: kelas.sks,
        })
        .from(krsItem)
        .innerJoin(kelas, and(eq(kelas.institusiId, krsItem.institusiId), eq(kelas.id, krsItem.kelasId)))
        .where(
          and(
            eq(krsItem.institusiId, institusiId),
            eq(kelas.semesterId, sem.id),
            inArray(krsItem.mahasiswaId, ids),
          ),
        )
        .orderBy(asc(kelas.kode))
    : [];

  const tByM = new Map(tagihanRows.map((t) => [t.mahasiswaId, t]));
  const kByM = new Map<string, typeof krsRows>();
  for (const k of krsRows) kByM.set(k.mahasiswaId, [...(kByM.get(k.mahasiswaId) ?? []), k]);

  const data = page.map<DataMitra>((m) => {
    const t = tByM.get(m.id);
    const items = (kByM.get(m.id) ?? []).map((k) => ({ kode: k.kode, mataKuliah: k.mataKuliah, sks: k.sks }));
    return {
      nim: m.nim,
      nama: m.nama,
      prodi: m.prodi,
      angkatan: m.angkatan,
      semester: sem?.nama ?? null,
      ukt: t ? { nomor: t.nomor, status: t.status } : null,
      krs: { totalSks: items.reduce((n, i) => n + i.sks, 0), kelas: items },
    };
  });

  return { data, nextCursor: hasMore ? page[page.length - 1].nim : null };
}
