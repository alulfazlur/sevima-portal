"use server";

import { createHash } from "node:crypto";
import { demoFlag } from "@/lib/flags";
import { decodeMockReference, sendMockWebhook, type MockEvent } from "@/server/gateway";

export type SimulationResult =
  | { ok: true; httpStatus: number; response: string; sent: string }
  | { ok: false; error: string };

/** Sisi "gateway": menembak webhook aplikasi dengan signature HMAC institusi. */
export async function simulatePayment(
  reference: string,
  event: MockEvent,
  fixedId: boolean,
): Promise<SimulationResult> {
  if (!demoFlag("MOCK_GATEWAY_ENABLED")) return { ok: false, error: "Mock gateway dinonaktifkan." };
  // Argumen server action berasal dari klien: validasi saat runtime, bukan hanya tipe TypeScript.
  if (event !== "payment.success" && event !== "payment.expired") {
    return { ok: false, error: "Jenis event tidak dikenal." };
  }
  // Referensi bertanda tangan: hanya yang dibuat server yang lolos.
  const charge = decodeMockReference(reference);
  if (!charge) return { ok: false, error: "Referensi pembayaran tidak valid." };

  try {
    const r = await sendMockWebhook({
      institutionCode: charge.institution,
      invoiceNumber: charge.number,
      amount: charge.amount,
      event,
      // event_id tetap -> dipakai untuk menguji idempotensi (pengiriman ulang).
      eventId: fixedId
        ? `evt_tetap_${createHash("sha256").update(`${reference}:${event}`).digest("hex").slice(0, 16)}`
        : undefined,
    });
    return { ok: true, httpStatus: r.status, response: r.body, sent: r.sent };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Gagal mengirim webhook." };
  }
}
