import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { signPayload } from "./webhook";

/**
 * Boundary to the payment gateway. The application depends only on this interface,
 * so replacing the mock with a real gateway changes only one file.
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
 * The reference is signed (HMAC) with a key derived from
 * SESSION_PASSWORD. Without this, anyone could craft a reference for any
 * invoice and then use the mock page as a webhook "signing machine".
 * With the signature, only references created by the server (through startPayment
 * by the logged-in student, for their own invoice) can be used.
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

/** Mock gateway: no state is stored, the reference carries the charge data. */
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
 * The "gateway" side of the mock: builds the payload, signs it with the institution's
 * secret (from env HMAC_SECRET_<CODE>), then calls the application's webhook.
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
