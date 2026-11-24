/**
 * CLI mock gateway: mengirim webhook bertanda tangan HMAC ke aplikasi.
 *
 *   npm run gateway:send -- --institution UCD --invoice UKT-2026-0002 --event payment.success
 *
 * Opsi:
 *   --institution  institution code (required); secret dari env HMAC_SECRET_<KODE>
 *   --invoice      invoice number (required)
 *   --event       payment.success | payment.expired (default payment.success)
 *   --amount       payment amount (opsional; bila beda dari tagihan -> anomali)
 *   --event-id    event_id tetap; kirim dua kali untuk menguji idempotensi
 *   --bad-signature  kirim dengan signature salah (harus ditolak 401)
 */
import { sendMockWebhook, type MockEvent } from "../src/server/gateway";
import { signPayload } from "../src/server/webhook";

const args = process.argv.slice(2);
const get = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

const institutionCode = get("institution");
const invoiceNumber = get("invoice");
const event = (get("event") ?? "payment.success") as MockEvent;

if (!institutionCode || !invoiceNumber || !["payment.success", "payment.expired"].includes(event)) {
  console.error("Pemakaian: npm run gateway:send -- --institution UCD --invoice UKT-2026-0002 [--event payment.success|payment.expired] [--amount N] [--event-id ID] [--bad-signature]");
  process.exit(1);
}

async function main() {
  if (args.includes("--bad-signature")) {
    const body = JSON.stringify({
      event_id: `evt_palsu_${Date.now()}`,
      event,
      institution: institutionCode,
      invoice_number: invoiceNumber,
    });
    const res = await fetch(`${process.env.APP_URL ?? "http://localhost:3000"}/api/webhooks/gateway`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-signature": signPayload("secret-salah", body) },
      body,
    });
    console.log(res.status, await res.text());
    return;
  }

  const amount = get("amount");
  const r = await sendMockWebhook({
    institutionCode: institutionCode!,
    invoiceNumber: invoiceNumber!,
    event,
    amount: amount ? Number(amount) : undefined,
    eventId: get("event-id"),
  });
  console.log(`HTTP ${r.status}  ${r.body}`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
