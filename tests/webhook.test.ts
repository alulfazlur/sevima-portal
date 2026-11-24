import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { dbAdmin } from "@/db/admin";
import { invoices, webhookEvents } from "@/db/schema";
import { processWebhook, decideTransition } from "@/server/webhook";
import {
  seedCampus,
  seedStudent,
  seedInvoice,
  buildWebhook,
  resetDb,
} from "./helpers";

async function invoiceStatus(id: string) {
  const [t] = await dbAdmin.select().from(invoices).where(eq(invoices.id, id));
  return t.status;
}

async function setup(status: "unpaid" | "paid" | "expired" = "unpaid") {
  const { inst, sem } = await seedCampus("UCD");
  const { student } = await seedStudent(inst.id);
  const t = await seedInvoice(inst.id, student.id, sem.id, { number: "UKT-0001", status });
  return { inst, t };
}

beforeEach(resetDb);

describe("webhook: signature", () => {
  it("menerima signature valid dan melunasi tagihan", async () => {
    const { inst, t } = await setup();
    const { raw, signature } = buildWebhook(inst.secret, { institution: "UCD", number: "UKT-0001" });

    const res = await processWebhook(raw, signature);

    expect(res.httpStatus).toBe(200);
    expect(res.body.result).toBe("processed");
    expect(await invoiceStatus(t.id)).toBe("paid");
  });

  it("menerima format 'sha256=<hex>'", async () => {
    const { inst, t } = await setup();
    const { raw, signature } = buildWebhook(inst.secret, { institution: "UCD", number: "UKT-0001" });

    const res = await processWebhook(raw, `sha256=${signature}`);

    expect(res.httpStatus).toBe(200);
    expect(await invoiceStatus(t.id)).toBe("paid");
  });

  it("menolak signature salah dengan 401 dan tidak mengubah tagihan", async () => {
    const { inst, t } = await setup();
    const { raw } = buildWebhook(inst.secret, { institution: "UCD", number: "UKT-0001" });

    const res = await processWebhook(raw, "deadbeef");

    expect(res.httpStatus).toBe(401);
    expect(await invoiceStatus(t.id)).toBe("unpaid");
  });

  it("menolak jika header signature tidak ada", async () => {
    const { inst } = await setup();
    const { raw } = buildWebhook(inst.secret, { institution: "UCD", number: "UKT-0001" });
    expect((await processWebhook(raw, null)).httpStatus).toBe(401);
  });

  it("menolak signature yang dibuat dengan secret institusi LAIN", async () => {
    const { t } = await setup();
    const { inst: instB } = await seedCampus("ITBH");
    // Penyerang memegang secret ITBH tetapi mengaku sebagai UCD.
    const { raw, signature } = buildWebhook(instB.secret, { institution: "UCD", number: "UKT-0001" });

    const res = await processWebhook(raw, signature);

    expect(res.httpStatus).toBe(401);
    expect(await invoiceStatus(t.id)).toBe("unpaid");
  });

  it("memberi respons yang sama untuk institusi tidak dikenal (tidak membocorkan kode)", async () => {
    const { raw, signature } = buildWebhook("apa-saja", { institution: "XXX", number: "UKT-0001" });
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
    const { raw, signature } = buildWebhook(inst.secret, { institution: "UCD", number: "UKT-0001" });
    const modified = raw.replace("UKT-0001", "UKT-0002");
    expect((await processWebhook(modified, signature)).httpStatus).toBe(401);
  });
});

describe("webhook: idempotensi", () => {
  it("event_id yang sama diproses sekali; pengiriman ulang = duplikat", async () => {
    const { inst, t } = await setup();
    const w = buildWebhook(inst.secret, { institution: "UCD", number: "UKT-0001", eventId: "evt_1" });

    const a = await processWebhook(w.raw, w.signature);
    const b = await processWebhook(w.raw, w.signature);

    expect(a.body.result).toBe("processed");
    expect(b.httpStatus).toBe(200);
    expect(b.body.result).toBe("duplicate");
    expect(await invoiceStatus(t.id)).toBe("paid");
  });

  it("pengiriman duplikat TIDAK menimpa status yang sudah berubah setelahnya", async () => {
    const { inst, t } = await setup();
    const expired = buildWebhook(inst.secret, {
      institution: "UCD", number: "UKT-0001", event: "payment.expired", eventId: "evt_exp",
    });
    const success = buildWebhook(inst.secret, {
      institution: "UCD", number: "UKT-0001", event: "payment.success", eventId: "evt_ok",
    });

    await processWebhook(expired.raw, expired.signature);
    await processWebhook(success.raw, success.signature); // -> lunas
    await processWebhook(expired.raw, expired.signature); // duplikat lama

    expect(await invoiceStatus(t.id)).toBe("paid");
  });

  it("10 pengiriman PARALEL dengan event_id sama: tepat satu diproses", async () => {
    const { inst } = await setup();
    const w = buildWebhook(inst.secret, { institution: "UCD", number: "UKT-0001", eventId: "evt_par" });

    const result = await Promise.all(
      Array.from({ length: 10 }, () => processWebhook(w.raw, w.signature)),
    );

    expect(result.filter((h) => h.body.result === "processed")).toHaveLength(1);
    expect(result.filter((h) => h.body.result === "duplicate")).toHaveLength(9);
    expect(result.every((h) => h.httpStatus === 200)).toBe(true);
  });

  it("event_id yang sama boleh dipakai institusi berbeda", async () => {
    const a = await setup();
    const b = await seedCampus("ITBH");
    const { student } = await seedStudent(b.inst.id);
    const tb = await seedInvoice(b.inst.id, student.id, b.sem.id, { number: "UKT-0001" });

    const wa = buildWebhook(a.inst.secret, { institution: "UCD", number: "UKT-0001", eventId: "evt_same" });
    const wb = buildWebhook(b.inst.secret, { institution: "ITBH", number: "UKT-0001", eventId: "evt_same" });

    expect((await processWebhook(wa.raw, wa.signature)).body.result).toBe("processed");
    expect((await processWebhook(wb.raw, wb.signature)).body.result).toBe("processed");
    expect(await invoiceStatus(a.t.id)).toBe("paid");
    expect(await invoiceStatus(tb.id)).toBe("paid");
  });

  it("event ber-signature palsu tidak bisa 'memblokir' event_id yang sah", async () => {
    const { inst, t } = await setup();
    const forged = buildWebhook("secret-salah", { institution: "UCD", number: "UKT-0001", eventId: "evt_x" });
    const valid = buildWebhook(inst.secret, { institution: "UCD", number: "UKT-0001", eventId: "evt_x" });

    await processWebhook(forged.raw, forged.signature);
    const res = await processWebhook(valid.raw, valid.signature);

    expect(res.body.result).toBe("processed");
    expect(await invoiceStatus(t.id)).toBe("paid");
  });
});

describe("webhook: status mencerminkan kondisi pembayaran sebenarnya", () => {
  it("payment.expired mengubah belum_bayar menjadi kedaluwarsa", async () => {
    const { inst, t } = await setup();
    const w = buildWebhook(inst.secret, { institution: "UCD", number: "UKT-0001", event: "payment.expired" });
    await processWebhook(w.raw, w.signature);
    expect(await invoiceStatus(t.id)).toBe("expired");
  });

  it("event tidak berurutan: expired datang SETELAH success -> tetap lunas", async () => {
    const { inst, t } = await setup();
    const ok = buildWebhook(inst.secret, { institution: "UCD", number: "UKT-0001", event: "payment.success" });
    const exp = buildWebhook(inst.secret, { institution: "UCD", number: "UKT-0001", event: "payment.expired" });

    await processWebhook(ok.raw, ok.signature);
    const res = await processWebhook(exp.raw, exp.signature);

    expect(res.body.result).toBe("ignored");
    expect(await invoiceStatus(t.id)).toBe("paid");
  });

  it("pembayaran terlambat: success setelah kedaluwarsa -> lunas", async () => {
    const { inst, t } = await setup("expired");
    const w = buildWebhook(inst.secret, { institution: "UCD", number: "UKT-0001", event: "payment.success" });
    await processWebhook(w.raw, w.signature);
    expect(await invoiceStatus(t.id)).toBe("paid");
  });

  it("jumlah tidak cocok -> anomali, tagihan TIDAK dilunasi", async () => {
    const { inst, t } = await setup();
    const w = buildWebhook(inst.secret, {
      institution: "UCD", number: "UKT-0001", event: "payment.success", amount: 1000,
    });
    const res = await processWebhook(w.raw, w.signature);
    expect(res.body.result).toBe("anomaly");
    expect(await invoiceStatus(t.id)).toBe("unpaid");
  });

  it("nomor tagihan tidak dikenal -> 200 + dicatat, tanpa error", async () => {
    const { inst } = await setup();
    const w = buildWebhook(inst.secret, { institution: "UCD", number: "TIDAK-ADA" });
    const res = await processWebhook(w.raw, w.signature);
    expect(res.httpStatus).toBe(200);
    expect(res.body.result).toBe("ignored");
  });

  it("success dan expired bersamaan: hasil akhir selalu lunas", async () => {
    const { inst, t } = await setup();
    const ok = buildWebhook(inst.secret, { institution: "UCD", number: "UKT-0001", event: "payment.success" });
    const exp = buildWebhook(inst.secret, { institution: "UCD", number: "UKT-0001", event: "payment.expired" });

    await Promise.all([
      processWebhook(exp.raw, exp.signature),
      processWebhook(ok.raw, ok.signature),
      processWebhook(exp.raw, exp.signature),
    ]);

    expect(await invoiceStatus(t.id)).toBe("paid");
  });

  it("decideTransition: lunas bersifat final terhadap expired", () => {
    expect(
      decideTransition({ status: "paid", event: "payment.expired", invoiceAmount: 1 }).newStatus,
    ).toBeUndefined();
  });
});

describe("webhook: audit", () => {
  it("SEMUA notifikasi dicatat: sah, duplikat, signature salah, dan bukan JSON", async () => {
    const { inst } = await setup();
    const w = buildWebhook(inst.secret, { institution: "UCD", number: "UKT-0001", eventId: "evt_a" });

    await processWebhook(w.raw, w.signature); // diproses
    await processWebhook(w.raw, w.signature); // duplikat
    await processWebhook(w.raw, "salah"); // ditolak
    await processWebhook("{{", "x"); // ditolak

    const rows = await dbAdmin.select().from(webhookEvents);
    expect(rows.map((r) => r.result).sort()).toEqual(["duplicate", "processed", "rejected", "rejected"]);
    expect(rows.find((r) => r.result === "rejected" && r.institutionId)?.signatureValid).toBe(false);
    // raw body disimpan apa adanya
    expect(rows.some((r) => r.payload === w.raw)).toBe(true);
  });

  it("webhook institusi A tidak mengubah tagihan ber-nomor sama milik institusi B", async () => {
    const a = await setup();
    const b = await seedCampus("ITBH");
    const { student } = await seedStudent(b.inst.id);
    const tb = await seedInvoice(b.inst.id, student.id, b.sem.id, { number: "UKT-0001" });

    const w = buildWebhook(a.inst.secret, { institution: "UCD", number: "UKT-0001" });
    await processWebhook(w.raw, w.signature);

    expect(await invoiceStatus(a.t.id)).toBe("paid");
    const [rowB] = await dbAdmin
      .select()
      .from(invoices)
      .where(and(eq(invoices.institutionId, b.inst.id), eq(invoices.id, tb.id)));
    expect(rowB.status).toBe("unpaid");
  });
});
