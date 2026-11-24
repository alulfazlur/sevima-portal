/**
 * Mock gateway CLI: sends an HMAC-signed webhook to the application.
 *
 *   npm run gateway:send -- --institution UCD --invoice UKT-2026-0002 --event payment.success
 *
 * Options:
 *   --institution  institution code (required); secret from env HMAC_SECRET_<CODE>
 *   --invoice      invoice number (required)
 *   --event       payment.success | payment.expired (default payment.success)
 *   --amount       payment amount (optional; if different from the invoice -> anomaly)
 *   --event-id    fixed event_id; send twice to test idempotency
 *   --bad-signature  send with a wrong signature (must be rejected with 401)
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
