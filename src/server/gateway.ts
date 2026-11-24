import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { signPayload } from "./webhook";

/**
 * Batas ke payment gateway. Aplikasi hanya bergantung pada interface ini,
 * jadi mengganti mock dengan gateway sungguhan hanya mengubah satu file.
 */
export interface PaymentGateway {
  createCharge(input: {
    institutionCode: string;
    invoiceNumber: string;
    amount: number;
  }): Promise<{ reference: string; paymentUrl: string }>;
}

type MockCharge = { institution: string; number: string; amount: number };

/**
 * Referensi ditandatangani (HMAC) dengan kunci yang diturunkan dari
 * SESSION_PASSWORD. Tanpa ini, siapa pun bisa menyusun referensi untuk tagihan
 * mana pun lalu memakai halaman mock sebagai "mesin tanda tangan" webhook.
 * Dengan tanda tangan, hanya referensi yang dibuat server (lewat startPayment
 * oleh mahasiswa yang login, untuk tagihannya sendiri) yang bisa dipakai.
 */
function signReference(payload: string) {
  const baseSecret = process.env.SESSION_PASSWORD;
  if (!baseSecret) throw new Error("SESSION_PASSWORD belum diatur.");
  const derivedKey = createHmac("sha256", baseSecret).update("mock-gateway-reference-v1").digest();
  return createHmac("sha256", derivedKey).update(payload).digest("base64url");
}

export function encodeMockReference(c: MockCharge) {
  const payload = Buffer.from(JSON.stringify(c)).toString("base64url");
  return `${payload}.${signReference(payload)}`;
}

export function decodeMockReference(ref: string): MockCharge | null {
  try {
    const [payload, sig, extra] = ref.split(".");
    if (!payload || !sig || extra !== undefined) return null;
    const a = Buffer.from(sig);
    const b = Buffer.from(signReference(payload));
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    const c = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (
      typeof c.institution === "string" &&
      typeof c.number === "string" &&
      Number.isInteger(c.amount)
    ) {
      return c;
    }
  } catch {
    // referensi rusak
  }
  return null;
}

/** Mock gateway: state tidak disimpan, referensi memuat data charge. */
export const mockGateway: PaymentGateway = {
  async createCharge({ institutionCode, invoiceNumber, amount }) {
    const reference = encodeMockReference({
      institution: institutionCode,
      number: invoiceNumber,
      amount,
    });
    return { reference, paymentUrl: `/mock-gateway/pay/${reference}` };
  },
};

export type MockEvent = "payment.success" | "payment.expired";

/**
 * Sisi "gateway" dari mock: membuat payload, menandatangani dengan secret
 * institusi (dari env HMAC_SECRET_<KODE>), lalu memanggil webhook aplikasi.
 */
export async function sendMockWebhook(input: {
  institutionCode: string;
  invoiceNumber: string;
  amount?: number;
  event: MockEvent;
  eventId?: string;
}) {
  const secret = process.env[`HMAC_SECRET_${input.institutionCode.toUpperCase()}`];
  if (!secret) {
    throw new Error(`HMAC_SECRET_${input.institutionCode.toUpperCase()} belum diatur di .env`);
  }
  const body = JSON.stringify({
    event_id: input.eventId ?? `evt_${randomUUID()}`,
    event: input.event,
    institution: input.institutionCode,
    invoice_number: input.invoiceNumber,
    ...(input.amount !== undefined ? { amount: input.amount } : {}),
    occurred_at: new Date().toISOString(),
  });
  const res = await fetch(`${process.env.APP_URL ?? "http://localhost:3000"}/api/webhooks/gateway`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-signature": signPayload(secret, body) },
    body,
  });
  return { status: res.status, body: await res.text(), sent: body };
}
