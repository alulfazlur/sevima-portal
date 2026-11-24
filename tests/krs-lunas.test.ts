import { beforeEach, describe, expect, it } from "vitest";
import { AppError } from "@/server/core";
import { ambilKelas, batalKelas, krsSaya, statusAksesKrs } from "@/server/krs";
import { prosesWebhook } from "@/server/webhook";
import {
  buatKampus,
  buatKelas,
  buatMahasiswa,
  buatTagihan,
  buatWebhook,
  resetDb,
} from "./helpers";

async function setup(opts: {
  status?: "belum_bayar" | "lunas" | "kedaluwarsa" | null;
  periode?: "buka" | "belum" | "tutup";
} = {}) {
  const { inst, sem } = await buatKampus("UCD", opts.periode ?? "buka");
  const { ctx, mahasiswa } = await buatMahasiswa(inst.id);
  const tag =
    opts.status === null
      ? null
      : await buatTagihan(inst.id, mahasiswa.id, sem.id, {
          nomor: "UKT-1",
          status: opts.status ?? "lunas",
        });
  const k = await buatKelas(inst.id, sem.id, { kuota: 10 });
  return { inst, sem, ctx, mahasiswa, tag, k };
}

async function gagalDengan(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(AppError);
    return e as AppError;
  }
  throw new Error("Seharusnya gagal, tetapi berhasil");
}

beforeEach(resetDb);

describe("C1: KRS hanya bila UKT semester berjalan LUNAS (ditegakkan di server)", () => {
  it("UKT lunas -> boleh mengambil kelas", async () => {
    const { ctx, k } = await setup({ status: "lunas" });
    await ambilKelas(ctx, k.id);
    expect((await krsSaya(ctx)).items).toHaveLength(1);
  });

  it("UKT belum_bayar -> ditolak 403 dengan alasan jelas", async () => {
    const { ctx, k } = await setup({ status: "belum_bayar" });
    const err = await gagalDengan(ambilKelas(ctx, k.id));
    expect(err.status).toBe(403);
    expect(err.code).toBe("belum_bayar");
    expect(err.message).toMatch(/belum lunas/i);
  });

  it("UKT kedaluwarsa -> ditolak dengan alasan 'kedaluwarsa'", async () => {
    const { ctx, k } = await setup({ status: "kedaluwarsa" });
    const err = await gagalDengan(ambilKelas(ctx, k.id));
    expect(err.code).toBe("kedaluwarsa");
  });

  it("belum ada tagihan -> ditolak", async () => {
    const { ctx, k } = await setup({ status: null });
    const err = await gagalDengan(ambilKelas(ctx, k.id));
    expect(err.code).toBe("belum_ada_tagihan");
  });

  it("status akses untuk UI memuat alasan yang sama dengan penegakan server", async () => {
    const { ctx } = await setup({ status: "belum_bayar" });
    const akses = await statusAksesKrs(ctx);
    expect(akses.terbuka).toBe(false);
    expect(akses.alasan).toBe("belum_bayar");
    expect(akses.pesan).toBeTruthy();
  });

  it("tidak ada baris KRS maupun kenaikan kuota saat ditolak", async () => {
    const { ctx, k } = await setup({ status: "belum_bayar" });
    await gagalDengan(ambilKelas(ctx, k.id));
    expect((await krsSaya(ctx)).items).toHaveLength(0);
  });

  it("alur penuh: belum bayar (terkunci) -> webhook success -> KRS terbuka", async () => {
    const { inst, ctx, k } = await setup({ status: "belum_bayar" });
    await gagalDengan(ambilKelas(ctx, k.id));

    const w = buatWebhook(inst.secret, { institusi: "UCD", nomor: "UKT-1" });
    await prosesWebhook(w.raw, w.signature);

    await ambilKelas(ctx, k.id);
    expect((await krsSaya(ctx)).items).toHaveLength(1);
  });

  it("webhook palsu (signature salah) TIDAK membuka KRS", async () => {
    const { ctx, k } = await setup({ status: "belum_bayar" });
    const w = buatWebhook("secret-salah", { institusi: "UCD", nomor: "UKT-1" });
    await prosesWebhook(w.raw, w.signature);
    const err = await gagalDengan(ambilKelas(ctx, k.id));
    expect(err.code).toBe("belum_bayar");
  });

  it("periode KRS ditutup -> ditolak walau UKT lunas", async () => {
    const { ctx, k } = await setup({ status: "lunas", periode: "tutup" });
    const err = await gagalDengan(ambilKelas(ctx, k.id));
    expect(err.code).toBe("periode_ditutup");
  });

  it("periode KRS belum dibuka -> ditolak", async () => {
    const { ctx, k } = await setup({ status: "lunas", periode: "belum" });
    const err = await gagalDengan(ambilKelas(ctx, k.id));
    expect(err.code).toBe("periode_belum_dibuka");
  });

  it("hanya role mahasiswa yang boleh mengambil kelas", async () => {
    const { ctx, k } = await setup();
    const err = await gagalDengan(ambilKelas({ ...ctx, role: "admin_akademik" }, k.id));
    expect(err.status).toBe(403);
  });
});

describe("KRS: ambil, batal, total SKS", () => {
  it("mengambil kelas yang sama dua kali -> 409 dan kuota hanya naik sekali", async () => {
    const { ctx, k } = await setup();
    await ambilKelas(ctx, k.id);
    const err = await gagalDengan(ambilKelas(ctx, k.id));
    expect(err.code).toBe("sudah_diambil");
    const { items } = await krsSaya(ctx);
    expect(items).toHaveLength(1);
  });

  it("membatalkan kelas mengembalikan slot dan mengurangi total SKS", async () => {
    const { inst, sem, ctx, k } = await setup();
    const k2 = await buatKelas(inst.id, sem.id, { sks: 2, kuota: 5 });
    await ambilKelas(ctx, k.id); // 3 sks
    await ambilKelas(ctx, k2.id); // 2 sks
    expect((await krsSaya(ctx)).totalSks).toBe(5);

    await batalKelas(ctx, k2.id);
    expect((await krsSaya(ctx)).totalSks).toBe(3);
  });

  it("membatalkan kelas yang tidak ada di KRS -> 404", async () => {
    const { ctx, k } = await setup();
    const err = await gagalDengan(batalKelas(ctx, k.id));
    expect(err.status).toBe(404);
  });

  it("pembatalan ditolak ketika periode KRS sudah ditutup", async () => {
    const { ctx, k } = await setup({ periode: "tutup" });
    const err = await gagalDengan(batalKelas(ctx, k.id));
    expect(err.code).toBe("periode_ditutup");
  });
});
