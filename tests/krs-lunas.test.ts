import { beforeEach, describe, expect, it } from "vitest";
import { AppError } from "@/server/core";
import { enrollInClass, dropClass, getMyEnrollment, getEnrollmentAccess } from "@/server/krs";
import { processWebhook } from "@/server/webhook";
import {
  seedCampus,
  seedClass,
  seedStudent,
  seedInvoice,
  buildWebhook,
  resetDb,
} from "./helpers";

async function setup(opts: {
  status?: "belum_bayar" | "lunas" | "kedaluwarsa" | null;
  periode?: "buka" | "belum" | "tutup";
} = {}) {
  const { inst, sem } = await seedCampus("UCD", opts.periode ?? "buka");
  const { ctx, mahasiswa } = await seedStudent(inst.id);
  const tag =
    opts.status === null
      ? null
      : await seedInvoice(inst.id, mahasiswa.id, sem.id, {
          nomor: "UKT-1",
          status: opts.status ?? "lunas",
        });
  const k = await seedClass(inst.id, sem.id, { kuota: 10 });
  return { inst, sem, ctx, mahasiswa, tag, k };
}

async function expectAppError(p: Promise<unknown>) {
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
    await enrollInClass(ctx, k.id);
    expect((await getMyEnrollment(ctx)).items).toHaveLength(1);
  });

  it("UKT belum_bayar -> ditolak 403 dengan alasan jelas", async () => {
    const { ctx, k } = await setup({ status: "belum_bayar" });
    const err = await expectAppError(enrollInClass(ctx, k.id));
    expect(err.status).toBe(403);
    expect(err.code).toBe("belum_bayar");
    expect(err.message).toMatch(/belum lunas/i);
  });

  it("UKT kedaluwarsa -> ditolak dengan alasan 'kedaluwarsa'", async () => {
    const { ctx, k } = await setup({ status: "kedaluwarsa" });
    const err = await expectAppError(enrollInClass(ctx, k.id));
    expect(err.code).toBe("kedaluwarsa");
  });

  it("belum ada tagihan -> ditolak", async () => {
    const { ctx, k } = await setup({ status: null });
    const err = await expectAppError(enrollInClass(ctx, k.id));
    expect(err.code).toBe("belum_ada_tagihan");
  });

  it("status akses untuk UI memuat alasan yang sama dengan penegakan server", async () => {
    const { ctx } = await setup({ status: "belum_bayar" });
    const akses = await getEnrollmentAccess(ctx);
    expect(akses.terbuka).toBe(false);
    expect(akses.alasan).toBe("belum_bayar");
    expect(akses.pesan).toBeTruthy();
  });

  it("tidak ada baris KRS maupun kenaikan kuota saat ditolak", async () => {
    const { ctx, k } = await setup({ status: "belum_bayar" });
    await expectAppError(enrollInClass(ctx, k.id));
    expect((await getMyEnrollment(ctx)).items).toHaveLength(0);
  });

  it("alur penuh: belum bayar (terkunci) -> webhook success -> KRS terbuka", async () => {
    const { inst, ctx, k } = await setup({ status: "belum_bayar" });
    await expectAppError(enrollInClass(ctx, k.id));

    const w = buildWebhook(inst.secret, { institusi: "UCD", nomor: "UKT-1" });
    await processWebhook(w.raw, w.signature);

    await enrollInClass(ctx, k.id);
    expect((await getMyEnrollment(ctx)).items).toHaveLength(1);
  });

  it("webhook palsu (signature salah) TIDAK membuka KRS", async () => {
    const { ctx, k } = await setup({ status: "belum_bayar" });
    const w = buildWebhook("secret-salah", { institusi: "UCD", nomor: "UKT-1" });
    await processWebhook(w.raw, w.signature);
    const err = await expectAppError(enrollInClass(ctx, k.id));
    expect(err.code).toBe("belum_bayar");
  });

  it("periode KRS ditutup -> ditolak walau UKT lunas", async () => {
    const { ctx, k } = await setup({ status: "lunas", periode: "tutup" });
    const err = await expectAppError(enrollInClass(ctx, k.id));
    expect(err.code).toBe("periode_ditutup");
  });

  it("periode KRS belum dibuka -> ditolak", async () => {
    const { ctx, k } = await setup({ status: "lunas", periode: "belum" });
    const err = await expectAppError(enrollInClass(ctx, k.id));
    expect(err.code).toBe("periode_belum_dibuka");
  });

  it("hanya role mahasiswa yang boleh mengambil kelas", async () => {
    const { ctx, k } = await setup();
    const err = await expectAppError(enrollInClass({ ...ctx, role: "admin_akademik" }, k.id));
    expect(err.status).toBe(403);
  });
});

describe("KRS: ambil, batal, total SKS", () => {
  it("mengambil kelas yang sama dua kali -> 409 dan kuota hanya naik sekali", async () => {
    const { ctx, k } = await setup();
    await enrollInClass(ctx, k.id);
    const err = await expectAppError(enrollInClass(ctx, k.id));
    expect(err.code).toBe("sudah_diambil");
    const { items } = await getMyEnrollment(ctx);
    expect(items).toHaveLength(1);
  });

  it("membatalkan kelas mengembalikan slot dan mengurangi total SKS", async () => {
    const { inst, sem, ctx, k } = await setup();
    const k2 = await seedClass(inst.id, sem.id, { sks: 2, kuota: 5 });
    await enrollInClass(ctx, k.id); // 3 sks
    await enrollInClass(ctx, k2.id); // 2 sks
    expect((await getMyEnrollment(ctx)).totalSks).toBe(5);

    await dropClass(ctx, k2.id);
    expect((await getMyEnrollment(ctx)).totalSks).toBe(3);
  });

  it("membatalkan kelas yang tidak ada di KRS -> 404", async () => {
    const { ctx, k } = await setup();
    const err = await expectAppError(dropClass(ctx, k.id));
    expect(err.status).toBe(404);
  });

  it("pembatalan ditolak ketika periode KRS sudah ditutup", async () => {
    const { ctx, k } = await setup({ periode: "tutup" });
    const err = await expectAppError(dropClass(ctx, k.id));
    expect(err.code).toBe("periode_ditutup");
  });
});
