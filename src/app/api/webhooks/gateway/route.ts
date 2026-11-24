import { processWebhook } from "@/server/webhook";

const MAX_BYTES = 64 * 1024;

/**
 * Payment gateway webhook.
 * Header: X-Signature = HMAC-SHA256(institution_secret, raw_body) in hex.
 * Payload documentation: see README.md, section "Mock payment gateway".
 */
export async function POST(request: Request) {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_BYTES) {
    return Response.json({ ok: false, error: "payload_too_large" }, { status: 413 });
  }

  // Raw body: the signature is computed from the exact bytes received.
  const raw = await request.text();
  if (Buffer.byteLength(raw) > MAX_BYTES) {
    return Response.json({ ok: false, error: "payload_too_large" }, { status: 413 });
  }

  try {
    const result = await processWebhook(raw, request.headers.get("x-signature"));
    return Response.json(result.body, { status: result.httpStatus });
  } catch (err) {
    // A 500 makes the gateway retry; the same event_id is safe to repeat (idempotent).
    console.error("webhook gagal diproses", err);
    return Response.json({ ok: false, error: "internal_error" }, { status: 500 });
  }
}
