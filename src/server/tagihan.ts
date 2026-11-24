import { and, count, desc, eq, ilike, or } from "drizzle-orm";
import { db } from "@/db/client";
import { institusi, mahasiswa, semester, tagihan } from "@/db/schema";
import { AppError, requireRole, type Ctx } from "./core";
import { mockGateway } from "./gateway";
import { getMahasiswa } from "./krs";

export type StatusTagihan = "belum_bayar" | "lunas" | "kedaluwarsa";

/** Tagihan UKT semester berjalan milik mahasiswa yang login. */
export async function tagihanSaya(ctx: Ctx) {
  const m = await getMahasiswa(db, ctx);
  const [row] = await db
    .select({
      id: tagihan.id,
      nomor: tagihan.nomor,
      jumlah: tagihan.jumlah,
      status: tagihan.status,
      jatuhTempo: tagihan.jatuhTempo,
      dibayarPada: tagihan.dibayarPada,
      semester: semester.nama,
    })
    .from(tagihan)
    .innerJoin(
      semester,
      and(
        eq(semester.institusiId, tagihan.institusiId),
        eq(semester.id, tagihan.semesterId),
        eq(semester.isBerjalan, true),
      ),
    )
    .where(and(eq(tagihan.institusiId, ctx.institusiId), eq(tagihan.mahasiswaId, m.id)));
  return row ?? null;
}

/** Memulai pembayaran lewat gateway; mengembalikan URL halaman bayar. */
export async function mulaiPembayaran(ctx: Ctx, tagihanId: string) {
  const m = await getMahasiswa(db, ctx);
  const [t] = await db
    .select()
    .from(tagihan)
    .where(
      and(
        eq(tagihan.institusiId, ctx.institusiId),
        eq(tagihan.id, tagihanId),
        eq(tagihan.mahasiswaId, m.id),
      ),
    );
  if (!t) throw new AppError("tagihan_tidak_ditemukan", "Tagihan tidak ditemukan.", 404);
  if (t.status === "lunas") {
    throw new AppError("sudah_lunas", "Tagihan ini sudah lunas.", 409);
  }

  const [inst] = await db.select().from(institusi).where(eq(institusi.id, ctx.institusiId));
  const charge = await mockGateway.createCharge({
    institusiKode: inst.kode,
    nomorTagihan: t.nomor,
    jumlah: t.jumlah,
  });
  await db
    .update(tagihan)
    .set({ gatewayRef: charge.reference, updatedAt: new Date() })
    .where(and(eq(tagihan.institusiId, ctx.institusiId), eq(tagihan.id, t.id)));
  return { paymentUrl: charge.paymentUrl };
}

const PAGE_SIZE = 25;

/** Admin keuangan: tagihan milik institusinya saja, dengan filter status. */
export async function daftarTagihanInstitusi(
  ctx: Ctx,
  opts: { status?: StatusTagihan; q?: string; page?: number } = {},
) {
  requireRole(ctx, "admin_keuangan");

  const q = opts.q?.trim();
  const like = q ? `%${q.replace(/[\\%_]/g, "\\$&")}%` : null;
  const where = and(
    eq(tagihan.institusiId, ctx.institusiId),
    opts.status ? eq(tagihan.status, opts.status) : undefined,
    like
      ? or(ilike(tagihan.nomor, like), ilike(mahasiswa.nim, like), ilike(mahasiswa.nama, like))
      : undefined,
  );

  function base() {
    return db
      .select({
        id: tagihan.id,
        nomor: tagihan.nomor,
        jumlah: tagihan.jumlah,
        status: tagihan.status,
        jatuhTempo: tagihan.jatuhTempo,
        dibayarPada: tagihan.dibayarPada,
        nim: mahasiswa.nim,
        nama: mahasiswa.nama,
        semester: semester.nama,
      })
      .from(tagihan)
      .innerJoin(
        mahasiswa,
        and(eq(mahasiswa.institusiId, tagihan.institusiId), eq(mahasiswa.id, tagihan.mahasiswaId)),
      )
      .innerJoin(
        semester,
        and(eq(semester.institusiId, tagihan.institusiId), eq(semester.id, tagihan.semesterId)),
      );
  }

  const page = Math.max(1, opts.page ?? 1);
  const rows = await base()
    .where(where)
    .orderBy(desc(tagihan.createdAt), desc(tagihan.nomor))
    .limit(PAGE_SIZE)
    .offset((page - 1) * PAGE_SIZE);

  const [{ total }] = await db
    .select({ total: count() })
    .from(tagihan)
    .innerJoin(
      mahasiswa,
      and(eq(mahasiswa.institusiId, tagihan.institusiId), eq(mahasiswa.id, tagihan.mahasiswaId)),
    )
    .where(where);

  return { rows, total, page, pageSize: PAGE_SIZE };
}

/** Ringkasan jumlah tagihan per status untuk institusi pengguna. */
export async function ringkasanTagihan(ctx: Ctx) {
  requireRole(ctx, "admin_keuangan");
  const rows = await db
    .select({ status: tagihan.status, n: count() })
    .from(tagihan)
    .where(eq(tagihan.institusiId, ctx.institusiId))
    .groupBy(tagihan.status);
  const out = { belum_bayar: 0, lunas: 0, kedaluwarsa: 0 };
  for (const r of rows) out[r.status] = r.n;
  return out;
}
