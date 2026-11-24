import { processWebhook } from "@/server/webhook";

const MAKS_BYTE = 64 * 1024;

/**
 * Webhook payment gateway.
 * Header: X-Signature = HMAC-SHA256(secret_institusi, raw_body) dalam hex.
 * Dokumentasi payload: lihat README.md bagian "Mock payment gateway".
 */
export async function POST(request: Request) {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAKS_BYTE) {
    return Response.json({ ok: false, error: "payload_too_large" }, { status: 413 });
  }

  // Raw body: signature dihitung dari byte yang persis diterima.
  const raw = await request.text();
  if (Buffer.byteLength(raw) > MAKS_BYTE) {
    return Response.json({ ok: false, error: "payload_too_large" }, { status: 413 });
  }

  try {
    const result = await processWebhook(raw, request.headers.get("x-signature"));
    return Response.json(result.body, { status: result.httpStatus });
  } catch (err) {
    // 500 membuat gateway mencoba lagi; event_id yang sama aman diulang (idempoten).
    console.error("webhook gagal diproses", err);
    return Response.json({ ok: false, error: "internal_error" }, { status: 500 });
  }
}
