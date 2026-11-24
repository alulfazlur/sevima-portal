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
  it("accepts a valid signature and marks the invoice paid", async () => {
    const { inst, t } = await setup();
    const { raw, signature } = buildWebhook(inst.secret, { institution: "UCD", number: "UKT-0001" });

    const res = await processWebhook(raw, signature);

    expect(res.httpStatus).toBe(200);
    expect(res.body.result).toBe("processed");
    expect(await invoiceStatus(t.id)).toBe("paid");
  });

  it("accepts the 'sha256=<hex>' format", async () => {
    const { inst, t } = await setup();
    const { raw, signature } = buildWebhook(inst.secret, { institution: "UCD", number: "UKT-0001" });

    const res = await processWebhook(raw, `sha256=${signature}`);

    expect(res.httpStatus).toBe(200);
    expect(await invoiceStatus(t.id)).toBe("paid");
  });

  it("rejects a wrong signature with 401 and does not change the invoice", async () => {
    const { inst, t } = await setup();
    const { raw } = buildWebhook(inst.secret, { institution: "UCD", number: "UKT-0001" });

    const res = await processWebhook(raw, "deadbeef");

    expect(res.httpStatus).toBe(401);
    expect(await invoiceStatus(t.id)).toBe("unpaid");
  });

  it("rejects when the signature header is missing", async () => {
    const { inst } = await setup();
    const { raw } = buildWebhook(inst.secret, { institution: "UCD", number: "UKT-0001" });
    expect((await processWebhook(raw, null)).httpStatus).toBe(401);
  });

  it("rejects a signature made with ANOTHER institution's secret", async () => {
    const { t } = await setup();
    const { inst: instB } = await seedCampus("ITBH");
    // The attacker holds ITBH's secret but claims to be UCD.
    const { raw, signature } = buildWebhook(instB.secret, { institution: "UCD", number: "UKT-0001" });

    const res = await processWebhook(raw, signature);

    expect(res.httpStatus).toBe(401);
    expect(await invoiceStatus(t.id)).toBe("unpaid");
  });

  it("gives the same response for an unknown institution (does not leak codes)", async () => {
    const { raw, signature } = buildWebhook("apa-saja", { institution: "XXX", number: "UKT-0001" });
    const res = await processWebhook(raw, signature);
    expect(res.httpStatus).toBe(401);
    expect(res.body.error).toBe("invalid_signature");
  });

  it("rejects a non-JSON body with 400", async () => {
    const res = await processWebhook("bukan json", "x");
    expect(res.httpStatus).toBe(400);
  });

  it("the signature is computed from the raw body: changing one byte invalidates it", async () => {
    const { inst } = await setup();
    const { raw, signature } = buildWebhook(inst.secret, { institution: "UCD", number: "UKT-0001" });
    const modified = raw.replace("UKT-0001", "UKT-0002");
    expect((await processWebhook(modified, signature)).httpStatus).toBe(401);
  });
});

describe("webhook: idempotency", () => {
  it("the same event_id is processed once; a re-delivery = duplicate", async () => {
    const { inst, t } = await setup();
    const w = buildWebhook(inst.secret, { institution: "UCD", number: "UKT-0001", eventId: "evt_1" });

    const a = await processWebhook(w.raw, w.signature);
    const b = await processWebhook(w.raw, w.signature);

    expect(a.body.result).toBe("processed");
    expect(b.httpStatus).toBe(200);
    expect(b.body.result).toBe("duplicate");
    expect(await invoiceStatus(t.id)).toBe("paid");
  });

  it("a duplicate delivery does NOT overwrite a status that changed afterwards", async () => {
    const { inst, t } = await setup();
    const expired = buildWebhook(inst.secret, {
      institution: "UCD", number: "UKT-0001", event: "payment.expired", eventId: "evt_exp",
    });
    const success = buildWebhook(inst.secret, {
      institution: "UCD", number: "UKT-0001", event: "payment.success", eventId: "evt_ok",
    });

    await processWebhook(expired.raw, expired.signature);
    await processWebhook(success.raw, success.signature); // -> paid
    await processWebhook(expired.raw, expired.signature); // old duplicate

    expect(await invoiceStatus(t.id)).toBe("paid");
  });

  it("10 PARALLEL deliveries with the same event_id: exactly one is processed", async () => {
    const { inst } = await setup();
    const w = buildWebhook(inst.secret, { institution: "UCD", number: "UKT-0001", eventId: "evt_par" });

    const result = await Promise.all(
      Array.from({ length: 10 }, () => processWebhook(w.raw, w.signature)),
    );

    expect(result.filter((h) => h.body.result === "processed")).toHaveLength(1);
    expect(result.filter((h) => h.body.result === "duplicate")).toHaveLength(9);
    expect(result.every((h) => h.httpStatus === 200)).toBe(true);
  });

  it("the same event_id may be used by a different institution", async () => {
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

  it("an event with a forged signature cannot 'block' a legitimate event_id", async () => {
    const { inst, t } = await setup();
    const forged = buildWebhook("secret-salah", { institution: "UCD", number: "UKT-0001", eventId: "evt_x" });
    const valid = buildWebhook(inst.secret, { institution: "UCD", number: "UKT-0001", eventId: "evt_x" });

    await processWebhook(forged.raw, forged.signature);
    const res = await processWebhook(valid.raw, valid.signature);

    expect(res.body.result).toBe("processed");
    expect(await invoiceStatus(t.id)).toBe("paid");
  });
});

describe("webhook: the status reflects the real payment state", () => {
  it("payment.expired turns unpaid into expired", async () => {
    const { inst, t } = await setup();
    const w = buildWebhook(inst.secret, { institution: "UCD", number: "UKT-0001", event: "payment.expired" });
    await processWebhook(w.raw, w.signature);
    expect(await invoiceStatus(t.id)).toBe("expired");
  });

  it("out-of-order events: expired arrives AFTER success -> stays paid", async () => {
    const { inst, t } = await setup();
    const ok = buildWebhook(inst.secret, { institution: "UCD", number: "UKT-0001", event: "payment.success" });
    const exp = buildWebhook(inst.secret, { institution: "UCD", number: "UKT-0001", event: "payment.expired" });

    await processWebhook(ok.raw, ok.signature);
    const res = await processWebhook(exp.raw, exp.signature);

    expect(res.body.result).toBe("ignored");
    expect(await invoiceStatus(t.id)).toBe("paid");
  });

  it("late payment: success after expiry -> paid", async () => {
    const { inst, t } = await setup("expired");
    const w = buildWebhook(inst.secret, { institution: "UCD", number: "UKT-0001", event: "payment.success" });
    await processWebhook(w.raw, w.signature);
    expect(await invoiceStatus(t.id)).toBe("paid");
  });

  it("amount mismatch -> anomaly, the invoice is NOT paid", async () => {
    const { inst, t } = await setup();
    const w = buildWebhook(inst.secret, {
      institution: "UCD", number: "UKT-0001", event: "payment.success", amount: 1000,
    });
    const res = await processWebhook(w.raw, w.signature);
    expect(res.body.result).toBe("anomaly");
    expect(await invoiceStatus(t.id)).toBe("unpaid");
  });

  it("unknown invoice number -> 200 + recorded, no error", async () => {
    const { inst } = await setup();
    const w = buildWebhook(inst.secret, { institution: "UCD", number: "TIDAK-ADA" });
    const res = await processWebhook(w.raw, w.signature);
    expect(res.httpStatus).toBe(200);
    expect(res.body.result).toBe("ignored");
  });

  it("success and expired at the same time: the final result is always paid", async () => {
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

  it("decideTransition: paid is final against expired", () => {
    expect(
      decideTransition({ status: "paid", event: "payment.expired", invoiceAmount: 1 }).newStatus,
    ).toBeUndefined();
  });
});

describe("webhook: audit", () => {
  it("ALL notifications are recorded: valid, duplicate, wrong signature, and not JSON", async () => {
    const { inst } = await setup();
    const w = buildWebhook(inst.secret, { institution: "UCD", number: "UKT-0001", eventId: "evt_a" });

    await processWebhook(w.raw, w.signature); // processed
    await processWebhook(w.raw, w.signature); // duplicate
    await processWebhook(w.raw, "wrong"); // rejected
    await processWebhook("{{", "x"); // rejected

    const rows = await dbAdmin.select().from(webhookEvents);
    expect(rows.map((r) => r.result).sort()).toEqual(["duplicate", "processed", "rejected", "rejected"]);
    expect(rows.find((r) => r.result === "rejected" && r.institutionId)?.signatureValid).toBe(false);
    // raw body disimpan apa adanya
    expect(rows.some((r) => r.payload === w.raw)).toBe(true);
  });

  it("institution A's webhook does not change institution B's invoice with the same number", async () => {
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
