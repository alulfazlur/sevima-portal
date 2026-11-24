import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { dbAdmin } from "@/db/admin";
import { tagihan, webhookEvents } from "@/db/schema";
import { processWebhook, decideTransition } from "@/server/webhook";
import {
  seedCampus,
  seedStudent,
  seedInvoice,
  buildWebhook,
  resetDb,
} from "./helpers";

async function invoiceStatus(id: string) {
  const [t] = await dbAdmin.select().from(tagihan).where(eq(tagihan.id, id));
  return t.status;
}

async function setup(status: "belum_bayar" | "lunas" | "kedaluwarsa" = "belum_bayar") {
  const { inst, sem } = await seedCampus("UCD");
  const { mahasiswa } = await seedStudent(inst.id);
  const t = await seedInvoice(inst.id, mahasiswa.id, sem.id, { nomor: "UKT-0001", status });
  return { inst, t };
}

beforeEach(resetDb);

describe("webhook: signature", () => {
  it("menerima signature valid dan melunasi tagihan", async () => {
    const { inst, t } = await setup();
    const { raw, signature } = buildWebhook(inst.secret, { institusi: "UCD", nomor: "UKT-0001" });

    const res = await processWebhook(raw, signature);

    expect(res.httpStatus).toBe(200);
    expect(res.body.hasil).toBe("diproses");
    expect(await invoiceStatus(t.id)).toBe("lunas");
  });

  it("menerima format 'sha256=<hex>'", async () => {
    const { inst, t } = await setup();
    const { raw, signature } = buildWebhook(inst.secret, { institusi: "UCD", nomor: "UKT-0001" });

    const res = await processWebhook(raw, `sha256=${signature}`);

    expect(res.httpStatus).toBe(200);
    expect(await invoiceStatus(t.id)).toBe("lunas");
  });

  it("menolak signature salah dengan 401 dan tidak mengubah tagihan", async () => {
    const { inst, t } = await setup();
    const { raw } = buildWebhook(inst.secret, { institusi: "UCD", nomor: "UKT-0001" });

    const res = await processWebhook(raw, "deadbeef");

    expect(res.httpStatus).toBe(401);
    expect(await invoiceStatus(t.id)).toBe("belum_bayar");
  });

  it("menolak jika header signature tidak ada", async () => {
    const { inst } = await setup();
    const { raw } = buildWebhook(inst.secret, { institusi: "UCD", nomor: "UKT-0001" });
    expect((await processWebhook(raw, null)).httpStatus).toBe(401);
  });

  it("menolak signature yang dibuat dengan secret institusi LAIN", async () => {
    const { t } = await setup();
    const { inst: instB } = await seedCampus("ITBH");
    // Penyerang memegang secret ITBH tetapi mengaku sebagai UCD.
    const { raw, signature } = buildWebhook(instB.secret, { institusi: "UCD", nomor: "UKT-0001" });

    const res = await processWebhook(raw, signature);

    expect(res.httpStatus).toBe(401);
    expect(await invoiceStatus(t.id)).toBe("belum_bayar");
  });

  it("memberi respons yang sama untuk institusi tidak dikenal (tidak membocorkan kode)", async () => {
    const { raw, signature } = buildWebhook("apa-saja", { institusi: "XXX", nomor: "UKT-0001" });
    const res = await processWebhook(raw, signature);
    expect(res.httpStatus).toBe(401);
    expect(res.body.error).toBe("invalid_signature");
  });

  it("menolak body yang bukan JSON dengan 400", async () => {
    const res = await processWebhook("bukan json", "x");
    expect(res.httpStatus).toBe(400);
  });

  it("signature dihitung dari raw body: mengubah satu byte membatalkannya", async () => {
    const { inst } = await setup();
    const { raw, signature } = buildWebhook(inst.secret, { institusi: "UCD", nomor: "UKT-0001" });
    const dimodifikasi = raw.replace("UKT-0001", "UKT-0002");
    expect((await processWebhook(dimodifikasi, signature)).httpStatus).toBe(401);
  });
});

describe("webhook: idempotensi", () => {
  it("event_id yang sama diproses sekali; pengiriman ulang = duplikat", async () => {
    const { inst, t } = await setup();
    const w = buildWebhook(inst.secret, { institusi: "UCD", nomor: "UKT-0001", eventId: "evt_1" });

    const a = await processWebhook(w.raw, w.signature);
    const b = await processWebhook(w.raw, w.signature);

    expect(a.body.hasil).toBe("diproses");
    expect(b.httpStatus).toBe(200);
    expect(b.body.hasil).toBe("duplikat");
    expect(await invoiceStatus(t.id)).toBe("lunas");
  });

  it("pengiriman duplikat TIDAK menimpa status yang sudah berubah setelahnya", async () => {
    const { inst, t } = await setup();
    const expired = buildWebhook(inst.secret, {
      institusi: "UCD", nomor: "UKT-0001", event: "payment.expired", eventId: "evt_exp",
    });
    const success = buildWebhook(inst.secret, {
      institusi: "UCD", nomor: "UKT-0001", event: "payment.success", eventId: "evt_ok",
    });

    await processWebhook(expired.raw, expired.signature);
    await processWebhook(success.raw, success.signature); // -> lunas
    await processWebhook(expired.raw, expired.signature); // duplikat lama

    expect(await invoiceStatus(t.id)).toBe("lunas");
  });

  it("10 pengiriman PARALEL dengan event_id sama: tepat satu diproses", async () => {
    const { inst } = await setup();
    const w = buildWebhook(inst.secret, { institusi: "UCD", nomor: "UKT-0001", eventId: "evt_par" });

    const hasil = await Promise.all(
      Array.from({ length: 10 }, () => processWebhook(w.raw, w.signature)),
    );

    expect(hasil.filter((h) => h.body.hasil === "diproses")).toHaveLength(1);
    expect(hasil.filter((h) => h.body.hasil === "duplikat")).toHaveLength(9);
    expect(hasil.every((h) => h.httpStatus === 200)).toBe(true);
  });

  it("event_id yang sama boleh dipakai institusi berbeda", async () => {
    const a = await setup();
    const b = await seedCampus("ITBH");
    const { mahasiswa } = await seedStudent(b.inst.id);
    const tb = await seedInvoice(b.inst.id, mahasiswa.id, b.sem.id, { nomor: "UKT-0001" });

    const wa = buildWebhook(a.inst.secret, { institusi: "UCD", nomor: "UKT-0001", eventId: "evt_same" });
    const wb = buildWebhook(b.inst.secret, { institusi: "ITBH", nomor: "UKT-0001", eventId: "evt_same" });

    expect((await processWebhook(wa.raw, wa.signature)).body.hasil).toBe("diproses");
    expect((await processWebhook(wb.raw, wb.signature)).body.hasil).toBe("diproses");
    expect(await invoiceStatus(a.t.id)).toBe("lunas");
    expect(await invoiceStatus(tb.id)).toBe("lunas");
  });

  it("event ber-signature palsu tidak bisa 'memblokir' event_id yang sah", async () => {
    const { inst, t } = await setup();
    const palsu = buildWebhook("secret-salah", { institusi: "UCD", nomor: "UKT-0001", eventId: "evt_x" });
    const sah = buildWebhook(inst.secret, { institusi: "UCD", nomor: "UKT-0001", eventId: "evt_x" });

    await processWebhook(palsu.raw, palsu.signature);
    const res = await processWebhook(sah.raw, sah.signature);

    expect(res.body.hasil).toBe("diproses");
    expect(await invoiceStatus(t.id)).toBe("lunas");
  });
});

describe("webhook: status mencerminkan kondisi pembayaran sebenarnya", () => {
  it("payment.expired mengubah belum_bayar menjadi kedaluwarsa", async () => {
    const { inst, t } = await setup();
    const w = buildWebhook(inst.secret, { institusi: "UCD", nomor: "UKT-0001", event: "payment.expired" });
    await processWebhook(w.raw, w.signature);
    expect(await invoiceStatus(t.id)).toBe("kedaluwarsa");
  });

  it("event tidak berurutan: expired datang SETELAH success -> tetap lunas", async () => {
    const { inst, t } = await setup();
    const ok = buildWebhook(inst.secret, { institusi: "UCD", nomor: "UKT-0001", event: "payment.success" });
    const exp = buildWebhook(inst.secret, { institusi: "UCD", nomor: "UKT-0001", event: "payment.expired" });

    await processWebhook(ok.raw, ok.signature);
    const res = await processWebhook(exp.raw, exp.signature);

    expect(res.body.hasil).toBe("diabaikan");
    expect(await invoiceStatus(t.id)).toBe("lunas");
  });

  it("pembayaran terlambat: success setelah kedaluwarsa -> lunas", async () => {
    const { inst, t } = await setup("kedaluwarsa");
    const w = buildWebhook(inst.secret, { institusi: "UCD", nomor: "UKT-0001", event: "payment.success" });
    await processWebhook(w.raw, w.signature);
    expect(await invoiceStatus(t.id)).toBe("lunas");
  });

  it("jumlah tidak cocok -> anomali, tagihan TIDAK dilunasi", async () => {
    const { inst, t } = await setup();
    const w = buildWebhook(inst.secret, {
      institusi: "UCD", nomor: "UKT-0001", event: "payment.success", jumlah: 1000,
    });
    const res = await processWebhook(w.raw, w.signature);
    expect(res.body.hasil).toBe("anomali");
    expect(await invoiceStatus(t.id)).toBe("belum_bayar");
  });

  it("nomor tagihan tidak dikenal -> 200 + dicatat, tanpa error", async () => {
    const { inst } = await setup();
    const w = buildWebhook(inst.secret, { institusi: "UCD", nomor: "TIDAK-ADA" });
    const res = await processWebhook(w.raw, w.signature);
    expect(res.httpStatus).toBe(200);
    expect(res.body.hasil).toBe("diabaikan");
  });

  it("success dan expired bersamaan: hasil akhir selalu lunas", async () => {
    const { inst, t } = await setup();
    const ok = buildWebhook(inst.secret, { institusi: "UCD", nomor: "UKT-0001", event: "payment.success" });
    const exp = buildWebhook(inst.secret, { institusi: "UCD", nomor: "UKT-0001", event: "payment.expired" });

    await Promise.all([
      processWebhook(exp.raw, exp.signature),
      processWebhook(ok.raw, ok.signature),
      processWebhook(exp.raw, exp.signature),
    ]);

    expect(await invoiceStatus(t.id)).toBe("lunas");
  });

  it("decideTransition: lunas bersifat final terhadap expired", () => {
    expect(
      decideTransition({ status: "lunas", event: "payment.expired", jumlahTagihan: 1 }).statusBaru,
    ).toBeUndefined();
  });
});

describe("webhook: audit", () => {
  it("SEMUA notifikasi dicatat: sah, duplikat, signature salah, dan bukan JSON", async () => {
    const { inst } = await setup();
    const w = buildWebhook(inst.secret, { institusi: "UCD", nomor: "UKT-0001", eventId: "evt_a" });

    await processWebhook(w.raw, w.signature); // diproses
    await processWebhook(w.raw, w.signature); // duplikat
    await processWebhook(w.raw, "salah"); // ditolak
    await processWebhook("{{", "x"); // ditolak

    const rows = await dbAdmin.select().from(webhookEvents);
    expect(rows.map((r) => r.hasil).sort()).toEqual(["diproses", "ditolak", "ditolak", "duplikat"]);
    expect(rows.find((r) => r.hasil === "ditolak" && r.institusiId)?.signatureValid).toBe(false);
    // raw body disimpan apa adanya
    expect(rows.some((r) => r.payload === w.raw)).toBe(true);
  });

  it("webhook institusi A tidak mengubah tagihan ber-nomor sama milik institusi B", async () => {
    const a = await setup();
    const b = await seedCampus("ITBH");
    const { mahasiswa } = await seedStudent(b.inst.id);
    const tb = await seedInvoice(b.inst.id, mahasiswa.id, b.sem.id, { nomor: "UKT-0001" });

    const w = buildWebhook(a.inst.secret, { institusi: "UCD", nomor: "UKT-0001" });
    await processWebhook(w.raw, w.signature);

    expect(await invoiceStatus(a.t.id)).toBe("lunas");
    const [rowB] = await dbAdmin
      .select()
      .from(tagihan)
      .where(and(eq(tagihan.institusiId, b.inst.id), eq(tagihan.id, tb.id)));
    expect(rowB.status).toBe("belum_bayar");
  });
});
