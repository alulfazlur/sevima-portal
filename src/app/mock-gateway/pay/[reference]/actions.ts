"use server";

import { createHash } from "node:crypto";
import { demoFlag, testToolsEnabled } from "@/lib/flags";
import { decodeMockReference, sendMockWebhook, type MockEvent } from "@/server/gateway";

export type SimulationResult =
  | { ok: true; httpStatus: number; response: string; sent: string }
  | { ok: false; error: string };

/** The "gateway" side: fires the application's webhook with the institution's HMAC signature. */
export async function simulatePayment(
  reference: string,
  event: MockEvent,
  fixedId: boolean,
): Promise<SimulationResult> {
  if (!demoFlag("MOCK_GATEWAY_ENABLED")) return { ok: false, error: "Mock gateway dinonaktifkan." };
  // Server action arguments come from the client: validate at runtime, not just via TypeScript types.
  if (event !== "payment.success" && event !== "payment.expired") {
    return { ok: false, error: "Jenis event tidak dikenal." };
  }
  // The "expired" simulation and the fixed event_id are testing tools: refuse them unless enabled.
  if ((event === "payment.expired" || fixedId) && !testToolsEnabled()) {
    return { ok: false, error: "Fitur pengujian tidak diaktifkan." };
  }
  // Signed reference: only ones created by the server pass.
  const charge = decodeMockReference(reference);
  if (!charge) return { ok: false, error: "Referensi pembayaran tidak valid." };

  try {
    const r = await sendMockWebhook({
      institutionCode: charge.institution,
      invoiceNumber: charge.number,
      amount: charge.amount,
      event,
      // Fixed event_id -> used to test idempotency (re-delivery).
      eventId: fixedId
        ? `evt_tetap_${createHash("sha256").update(`${reference}:${event}`).digest("hex").slice(0, 16)}`
        : undefined,
    });
    return { ok: true, httpStatus: r.status, response: r.body, sent: r.sent };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Gagal mengirim webhook." };
  }
}
