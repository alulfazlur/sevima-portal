import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { findInstitutionByCode, withTenant } from "@/db/tenant";
import { invoices, webhookEvents } from "@/db/schema";

type InvoiceStatus = "unpaid" | "paid" | "expired";
type WebhookOutcome = "processed" | "duplicate" | "ignored" | "anomaly" | "rejected";

const payloadSchema = z.object({
  event_id: z.string().min(1).max(128),
  event: z.string().min(1).max(64),
  institution: z.string().min(1).max(32),
  invoice_number: z.string().min(1).max(64),
  amount: z.number().int().positive().optional(),
  occurred_at: z.string().optional(),
});

export function signPayload(secret: string, rawBody: string): string {
  return createHmac("sha256", secret).update(rawBody).digest("hex");
}

/** Constant-time comparison. Accepts "<hex>" as well as "sha256=<hex>". */
export function verifySignature(
  secret: string,
  rawBody: string,
  header: string | null,
): boolean {
  if (!header) return false;
  const provided = Buffer.from(header.trim().replace(/^sha256=/i, "").toLowerCase());
  const expected = Buffer.from(signPayload(secret, rawBody));
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

type Transition = {
  newStatus?: InvoiceStatus;
  result: WebhookOutcome;
  note?: string;
};

/**
  * Invoice status transition rules (pure, no I/O).
 *
  *  - paid is final: an expired event that arrives later is ignored.
  *  - payment.success ALWAYS wins over expired: the money was received,
  *    so the status must reflect reality (late payment / events
  *    arriving out of order).
  *  - A mismatched amount does not pay the invoice automatically; it is flagged as an anomaly.
 */
export function decideTransition(input: {
  status: InvoiceStatus;
  event: string;
  invoiceAmount: number;
  eventAmount?: number;
}): Transition {
  const { status, event, invoiceAmount, eventAmount } = input;

  if (event === "payment.success") {
    if (status === "paid") {
      return { result: "ignored", note: "Tagihan sudah lunas." };
    }
    if (eventAmount !== undefined && eventAmount !== invoiceAmount) {
      return {
        result: "anomaly",
        note: `Jumlah pembayaran ${eventAmount} tidak sama dengan tagihan ${invoiceAmount}; status tidak diubah.`,
      };
    }
    return {
      newStatus: "paid",
      result: "processed",
      note:
        status === "expired"
          ? "Pembayaran diterima setelah kedaluwarsa; status dikoreksi menjadi lunas."
          : undefined,
    };
  }

  if (event === "payment.expired") {
    if (status === "unpaid") {
      return { newStatus: "expired", result: "processed" };
    }
    return {
      result: "ignored",
      note:
        status === "paid"
          ? "Tagihan sudah lunas; event kedaluwarsa diabaikan."
          : "Tagihan sudah berstatus kedaluwarsa.",
    };
  }

  return { result: "ignored", note: `Tipe event tidak dikenal: ${event.slice(0, 64)}` };
}

export type WebhookResult = {
  httpStatus: number;
  body: { ok: boolean; result?: WebhookOutcome; error?: string };
};

const trunc = (v: unknown, n = 64) => (typeof v === "string" ? v.slice(0, n) : null);

/**
  * Processes one gateway notification. Everything received is recorded in
  * webhook_events (audit), including rejected ones.
 *
  * Response codes:
  *  - 400 body is not JSON / wrong schema
  *  - 401 unknown institution OR wrong signature (deliberately the same,
  *        so institution codes cannot be guessed)
  *  - 200 processed, duplicate, ignored, or anomaly (already recorded; a retry
  *        will not change the outcome, so the gateway need not repeat it)
 */
export async function processWebhook(
  rawBody: string,
  signature: string | null,
): Promise<WebhookResult> {
  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
        // Without an institution: may be WRITTEN (untenanted_insert policy), but is not readable by any tenant.
    await db.insert(webhookEvents).values({
      payload: rawBody,
      signatureValid: false,
      result: "rejected",
      note: "Body bukan JSON yang valid.",
    });
    return { httpStatus: 400, body: { ok: false, error: "invalid_json" } };
  }

  const rawCode = (json as { institution?: unknown } | null)?.institution;
  const code = trunc(rawCode, 32);

    // The tenant is not proven at this point: lookup through a narrow definer function.
  const inst = code ? await findInstitutionByCode(code) : undefined;

  if (!inst || !verifySignature(inst.hmac_secret, rawBody, signature)) {
    const auditRow = {
      institutionId: inst?.id ?? null,
      institutionCode: code,
      eventId: trunc((json as { event_id?: unknown } | null)?.event_id, 128),
      type: trunc((json as { event?: unknown } | null)?.event),
      invoiceNumber: trunc((json as { invoice_number?: unknown } | null)?.invoice_number),
      payload: rawBody,
      signatureValid: false,
      result: "rejected" as const,
      note: inst ? "Signature tidak valid." : "Institusi tidak dikenal.",
    };
        // Known institution: the audit row is recorded under that tenant (INSERT only; no data is read yet).
    if (inst) await withTenant(inst.id, (tx) => tx.insert(webhookEvents).values(auditRow));
    else await db.insert(webhookEvents).values(auditRow);
    return { httpStatus: 401, body: { ok: false, error: "invalid_signature" } };
  }

    // From this point the sender has proven it holds the institution's secret.
  const parsed = payloadSchema.safeParse(json);
  if (!parsed.success) {
    await withTenant(inst.id, (tx) =>
      tx.insert(webhookEvents).values({
        institutionId: inst.id,
        institutionCode: inst.code,
        payload: rawBody,
        signatureValid: true,
        result: "rejected",
        note: "Payload tidak sesuai skema.",
      }),
    );
    return { httpStatus: 400, body: { ok: false, error: "invalid_payload" } };
  }
  const p = parsed.data;

  return withTenant(inst.id, async (tx) => {
    const base = {
      institutionId: inst.id,
      institutionCode: inst.code,
      eventId: p.event_id,
      type: p.event,
      invoiceNumber: p.invoice_number,
      payload: rawBody,
      signatureValid: true,
    } as const;

        // Idempotency: unique(event_key). Parallel deliveries with the same event_id
        // wait for each other here; the second one gets a conflict.
    const [first] = await tx
      .insert(webhookEvents)
      .values({ ...base, eventKey: `${inst.id}:${p.event_id}`, result: "processed" })
      .onConflictDoNothing({ target: webhookEvents.eventKey })
      .returning({ id: webhookEvents.id });

    if (!first) {
      await tx.insert(webhookEvents).values({
        ...base,
        result: "duplicate",
        note: "event_id sudah pernah diproses.",
      });
      return { httpStatus: 200, body: { ok: true, result: "duplicate" } };
    }

    const record = (result: WebhookOutcome, note?: string) =>
      tx
        .update(webhookEvents)
        .set({ result, note: note ?? null })
        .where(eq(webhookEvents.id, first.id));

        // Lock the invoice row: different events for the same invoice are processed
        // sequentially, so the final result does not depend on timing.
    const [t] = await tx
      .select()
      .from(invoices)
      .where(and(eq(invoices.institutionId, inst.id), eq(invoices.number, p.invoice_number)))
      .for("update");

    if (!t) {
      await record("ignored", "Nomor tagihan tidak ditemukan di institusi ini.");
      return { httpStatus: 200, body: { ok: true, result: "ignored" } };
    }

    const transition = decideTransition({
      status: t.status,
      event: p.event,
      invoiceAmount: t.amount,
      eventAmount: p.amount,
    });

    if (transition.newStatus) {
      const now = new Date();
      await tx
        .update(invoices)
        .set({
          status: transition.newStatus,
          paidAt: transition.newStatus === "paid" ? now : t.paidAt,
          updatedAt: now,
        })
        .where(and(eq(invoices.institutionId, inst.id), eq(invoices.id, t.id)));
    }

    await record(transition.result, transition.note);
    return { httpStatus: 200, body: { ok: true, result: transition.result } };
  });
}
