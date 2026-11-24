import { and, count, desc, eq, ilike, or } from "drizzle-orm";
import { withTenant } from "@/db/tenant";
import { institusi, mahasiswa, semester, tagihan } from "@/db/schema";
import { AppError, requireRole, type Ctx } from "./core";
import { mockGateway } from "./gateway";
import { getMahasiswa } from "./krs";

export type StatusTagihan = "belum_bayar" | "lunas" | "kedaluwarsa";

/** Tagihan UKT semester berjalan milik mahasiswa yang login. */
export async function tagihanSaya(ctx: Ctx) {
  return withTenant(ctx.institusiId, async (tx) => {
    const m = await getMahasiswa(tx, ctx);
    const [row] = await tx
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
  });
}

/** Memulai pembayaran lewat gateway; mengembalikan URL halaman bayar. */
export async function mulaiPembayaran(ctx: Ctx, tagihanId: string) {
  // 1) baca (transaksi singkat)
  const { t, kode } = await withTenant(ctx.institusiId, async (tx) => {
    const m = await getMahasiswa(tx, ctx);
    const [t] = await tx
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
    const [inst] = await tx.select().from(institusi).where(eq(institusi.id, ctx.institusiId));
    return { t, kode: inst.kode };
  });

  // 2) panggil gateway DI LUAR transaksi (gateway sungguhan = HTTP, jangan menahan koneksi DB)
  const charge = await mockGateway.createCharge({
    institusiKode: kode,
    nomorTagihan: t.nomor,
    jumlah: t.jumlah,
  });

  // 3) simpan referensi
  await withTenant(ctx.institusiId, (tx) =>
    tx
      .update(tagihan)
      .set({ gatewayRef: charge.reference, updatedAt: new Date() })
      .where(and(eq(tagihan.institusiId, ctx.institusiId), eq(tagihan.id, t.id))),
  );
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
  const page = Math.max(1, opts.page ?? 1);

  return withTenant(ctx.institusiId, async (tx) => {
    const rows = await tx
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
      )
      .where(where)
      .orderBy(desc(tagihan.createdAt), desc(tagihan.nomor))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE);

    const [{ total }] = await tx
      .select({ total: count() })
      .from(tagihan)
      .innerJoin(
        mahasiswa,
        and(eq(mahasiswa.institusiId, tagihan.institusiId), eq(mahasiswa.id, tagihan.mahasiswaId)),
      )
      .where(where);

    return { rows, total, page, pageSize: PAGE_SIZE };
  });
}

/** Ringkasan jumlah tagihan per status untuk institusi pengguna. */
export async function ringkasanTagihan(ctx: Ctx) {
  requireRole(ctx, "admin_keuangan");
  const rows = await withTenant(ctx.institusiId, (tx) =>
    tx
      .select({ status: tagihan.status, n: count() })
      .from(tagihan)
      .where(eq(tagihan.institusiId, ctx.institusiId))
      .groupBy(tagihan.status),
  );
  const out = { belum_bayar: 0, lunas: 0, kedaluwarsa: 0 };
  for (const r of rows) out[r.status] = r.n;
  return out;
}
