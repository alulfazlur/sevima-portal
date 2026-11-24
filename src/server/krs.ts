import { and, asc, eq, lt, sql } from "drizzle-orm";
import type { Db, Tx } from "@/db/client";
import { withTenant } from "@/db/tenant";
import { kelas, krsItem, mahasiswa, periodeKrs, semester, tagihan } from "@/db/schema";
import { AppError, requireRole, type Ctx } from "./core";

type Executor = Db | Tx;

export type AlasanTerkunci =
  | "tidak_ada_semester"
  | "belum_ada_tagihan"
  | "belum_bayar"
  | "kedaluwarsa"
  | "periode_belum_ada"
  | "periode_belum_dibuka"
  | "periode_ditutup";

const PESAN: Record<AlasanTerkunci, string> = {
  tidak_ada_semester: "Belum ada semester berjalan yang ditetapkan kampus.",
  belum_ada_tagihan: "Tagihan UKT semester ini belum diterbitkan. Hubungi bagian keuangan kampus.",
  belum_bayar: "UKT semester berjalan belum lunas. Selesaikan pembayaran untuk membuka KRS.",
  kedaluwarsa: "Tagihan UKT sudah kedaluwarsa. Lakukan pembayaran ulang atau hubungi bagian keuangan.",
  periode_belum_ada: "Periode KRS semester ini belum dibuat oleh admin akademik.",
  periode_belum_dibuka: "Periode KRS belum dibuka.",
  periode_ditutup: "Periode KRS sudah ditutup.",
};

export type StatusAkses = {
  terbuka: boolean;
  alasan?: AlasanTerkunci;
  pesan?: string;
  semester?: typeof semester.$inferSelect;
  periode?: typeof periodeKrs.$inferSelect;
  tagihan?: typeof tagihan.$inferSelect;
};

export async function getStudent(ex: Executor, ctx: Ctx) {
  requireRole(ctx, "mahasiswa");
  const [m] = await ex
    .select()
    .from(mahasiswa)
    .where(and(eq(mahasiswa.institusiId, ctx.institusiId), eq(mahasiswa.userId, ctx.userId)))
    .limit(1);
  if (!m) throw new AppError("mahasiswa_tidak_ditemukan", "Data mahasiswa tidak ditemukan.", 404);
  return m;
}

/**
 * SATU-SATUNYA tempat aturan "UKT lunas sebelum KRS" didefinisikan.
 * Dipakai oleh UI (menampilkan alasan terkunci) dan oleh enrollInClass
 * (penegakan di server), sehingga keduanya tidak bisa berbeda.
 */
export async function checkEnrollmentAccess(
  ex: Executor,
  institusiId: string,
  mahasiswaId: string,
  now: Date,
): Promise<StatusAkses> {
  const [sem] = await ex
    .select()
    .from(semester)
    .where(and(eq(semester.institusiId, institusiId), eq(semester.isBerjalan, true)));
  if (!sem) return locked("tidak_ada_semester");

  const [tag] = await ex
    .select()
    .from(tagihan)
    .where(
      and(
        eq(tagihan.institusiId, institusiId),
        eq(tagihan.mahasiswaId, mahasiswaId),
        eq(tagihan.semesterId, sem.id),
      ),
    );
  if (!tag) return locked("belum_ada_tagihan", { semester: sem });
  if (tag.status !== "lunas") {
    return locked(tag.status === "kedaluwarsa" ? "kedaluwarsa" : "belum_bayar", {
      semester: sem,
      tagihan: tag,
    });
  }

  const [per] = await ex
    .select()
    .from(periodeKrs)
    .where(and(eq(periodeKrs.institusiId, institusiId), eq(periodeKrs.semesterId, sem.id)));
  const ctxData = { semester: sem, tagihan: tag, periode: per };
  if (!per) return locked("periode_belum_ada", ctxData);
  if (now < per.mulai) return locked("periode_belum_dibuka", ctxData);
  if (now > per.selesai) return locked("periode_ditutup", ctxData);

  return { terbuka: true, ...ctxData };
}

function locked(alasan: AlasanTerkunci, extra: Partial<StatusAkses> = {}): StatusAkses {
  return { terbuka: false, alasan, pesan: PESAN[alasan], ...extra };
}

export async function getEnrollmentAccess(ctx: Ctx, now = new Date()) {
  return withTenant(ctx.institusiId, async (tx) => {
    const m = await getStudent(tx, ctx);
    return checkEnrollmentAccess(tx, ctx.institusiId, m.id, now);
  });
}

/**
 * Mengambil kelas. Seluruh pemeriksaan + penambahan peserta terjadi dalam
 * satu transaksi. Kuota dijaga oleh UPDATE atomik bersyarat (terisi < kuota)
 * dan CHECK constraint di database, bukan oleh "baca lalu tulis" di aplikasi.
 */
export async function enrollInClass(ctx: Ctx, kelasId: string, now = new Date()) {
  return withTenant(ctx.institusiId, async (tx) => {
    const m = await getStudent(tx, ctx);

    const akses = await checkEnrollmentAccess(tx, ctx.institusiId, m.id, now);
    if (!akses.terbuka) {
      throw new AppError(akses.alasan!, akses.pesan!, 403);
    }

    const [k] = await tx
      .select()
      .from(kelas)
      .where(and(eq(kelas.institusiId, ctx.institusiId), eq(kelas.id, kelasId)));
    if (!k) throw new AppError("kelas_tidak_ditemukan", "Kelas tidak ditemukan.", 404);
    if (k.semesterId !== akses.semester!.id) {
      throw new AppError("bukan_semester_berjalan", "Kelas ini bukan untuk semester berjalan.", 422);
    }

    const [baru] = await tx
      .insert(krsItem)
      .values({ institusiId: ctx.institusiId, mahasiswaId: m.id, kelasId })
      .onConflictDoNothing()
      .returning({ id: krsItem.id });
    if (!baru) {
      throw new AppError("sudah_diambil", "Kelas ini sudah ada di KRS Anda.", 409);
    }

    const [naik] = await tx
      .update(kelas)
      .set({ terisi: sql`${kelas.terisi} + 1` })
      .where(
        and(
          eq(kelas.institusiId, ctx.institusiId),
          eq(kelas.id, kelasId),
          lt(kelas.terisi, kelas.kuota),
        ),
      )
      .returning({ terisi: kelas.terisi });
    if (!naik) {
      // Melempar error membatalkan transaksi, termasuk baris krs_item di atas.
      throw new AppError("kelas_penuh", "Kuota kelas sudah penuh.", 409);
    }

    return { kelasId, terisi: naik.terisi };
  });
}

export async function dropClass(ctx: Ctx, kelasId: string, now = new Date()) {
  return withTenant(ctx.institusiId, async (tx) => {
    const m = await getStudent(tx, ctx);

    const [sem] = await tx
      .select()
      .from(semester)
      .where(and(eq(semester.institusiId, ctx.institusiId), eq(semester.isBerjalan, true)));
    const [per] = sem
      ? await tx
          .select()
          .from(periodeKrs)
          .where(and(eq(periodeKrs.institusiId, ctx.institusiId), eq(periodeKrs.semesterId, sem.id)))
      : [];
    if (!per || now < per.mulai || now > per.selesai) {
      throw new AppError("periode_ditutup", PESAN.periode_ditutup, 403);
    }

    const [hapus] = await tx
      .delete(krsItem)
      .where(
        and(
          eq(krsItem.institusiId, ctx.institusiId),
          eq(krsItem.mahasiswaId, m.id),
          eq(krsItem.kelasId, kelasId),
        ),
      )
      .returning({ id: krsItem.id });
    if (!hapus) throw new AppError("tidak_di_krs", "Kelas ini tidak ada di KRS Anda.", 404);

    await tx
      .update(kelas)
      .set({ terisi: sql`${kelas.terisi} - 1` })
      .where(and(eq(kelas.institusiId, ctx.institusiId), eq(kelas.id, kelasId)));
  });
}

/** Daftar kelas semester berjalan beserta sisa kuota dan status "sudah diambil". */
export async function listClassesForStudent(ctx: Ctx) {
  return withTenant(ctx.institusiId, async (tx) => {
    const m = await getStudent(tx, ctx);
    const rows = await tx
      .select({
        id: kelas.id,
        kode: kelas.kode,
        mataKuliah: kelas.mataKuliah,
        sks: kelas.sks,
        kuota: kelas.kuota,
        terisi: kelas.terisi,
        hari: kelas.hari,
        jamMulai: kelas.jamMulai,
        jamSelesai: kelas.jamSelesai,
        diambil: sql<boolean>`${krsItem.id} is not null`,
      })
      .from(kelas)
      .innerJoin(
        semester,
        and(
          eq(semester.institusiId, kelas.institusiId),
          eq(semester.id, kelas.semesterId),
          eq(semester.isBerjalan, true),
        ),
      )
      .leftJoin(
        krsItem,
        and(
          eq(krsItem.institusiId, kelas.institusiId),
          eq(krsItem.kelasId, kelas.id),
          eq(krsItem.mahasiswaId, m.id),
        ),
      )
      .where(eq(kelas.institusiId, ctx.institusiId))
      .orderBy(asc(kelas.kode));
    return rows.map((r) => ({ ...r, sisa: r.kuota - r.terisi }));
  });
}

export async function getMyEnrollment(ctx: Ctx) {
  return withTenant(ctx.institusiId, async (tx) => {
    const m = await getStudent(tx, ctx);
    const items = await tx
      .select({
        kelasId: kelas.id,
        kode: kelas.kode,
        mataKuliah: kelas.mataKuliah,
        sks: kelas.sks,
        hari: kelas.hari,
        jamMulai: kelas.jamMulai,
        jamSelesai: kelas.jamSelesai,
      })
      .from(krsItem)
      .innerJoin(
        kelas,
        and(eq(kelas.institusiId, krsItem.institusiId), eq(kelas.id, krsItem.kelasId)),
      )
      .innerJoin(
        semester,
        and(
          eq(semester.institusiId, kelas.institusiId),
          eq(semester.id, kelas.semesterId),
          eq(semester.isBerjalan, true),
        ),
      )
      .where(and(eq(krsItem.institusiId, ctx.institusiId), eq(krsItem.mahasiswaId, m.id)))
      .orderBy(asc(kelas.kode));
    return { items, totalSks: items.reduce((n, i) => n + i.sks, 0) };
  });
}
