import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { findInstitutionByCode, withTenant } from "@/db/tenant";
import { tagihan, webhookEvents } from "@/db/schema";

type StatusTagihan = "belum_bayar" | "lunas" | "kedaluwarsa";
type HasilWebhook = "diproses" | "duplikat" | "diabaikan" | "anomali" | "ditolak";

const payloadSchema = z.object({
  event_id: z.string().min(1).max(128),
  event: z.string().min(1).max(64),
  institusi: z.string().min(1).max(32),
  nomor_tagihan: z.string().min(1).max(64),
  jumlah: z.number().int().positive().optional(),
  occurred_at: z.string().optional(),
});

export function signPayload(secret: string, rawBody: string): string {
  return createHmac("sha256", secret).update(rawBody).digest("hex");
}

/** Perbandingan constant-time. Menerima "<hex>" maupun "sha256=<hex>". */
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

type Transisi = {
  statusBaru?: StatusTagihan;
  hasil: HasilWebhook;
  catatan?: string;
};

/**
 * Aturan transisi status tagihan (murni, tanpa I/O).
 *
 *  - lunas bersifat final: event kedaluwarsa yang datang belakangan diabaikan.
 *  - payment.success SELALU menang atas kedaluwarsa: uang sudah diterima,
 *    jadi status harus mencerminkan kenyataan (pembayaran terlambat / event
 *    datang tidak berurutan).
 *  - Jumlah yang tidak cocok tidak otomatis melunasi; ditandai anomali.
 */
export function decideTransition(input: {
  status: StatusTagihan;
  event: string;
  jumlahTagihan: number;
  jumlahEvent?: number;
}): Transisi {
  const { status, event, jumlahTagihan, jumlahEvent } = input;

  if (event === "payment.success") {
    if (status === "lunas") {
      return { hasil: "diabaikan", catatan: "Tagihan sudah lunas." };
    }
    if (jumlahEvent !== undefined && jumlahEvent !== jumlahTagihan) {
      return {
        hasil: "anomali",
        catatan: `Jumlah pembayaran ${jumlahEvent} tidak sama dengan tagihan ${jumlahTagihan}; status tidak diubah.`,
      };
    }
    return {
      statusBaru: "lunas",
      hasil: "diproses",
      catatan:
        status === "kedaluwarsa"
          ? "Pembayaran diterima setelah kedaluwarsa; status dikoreksi menjadi lunas."
          : undefined,
    };
  }

  if (event === "payment.expired") {
    if (status === "belum_bayar") {
      return { statusBaru: "kedaluwarsa", hasil: "diproses" };
    }
    return {
      hasil: "diabaikan",
      catatan:
        status === "lunas"
          ? "Tagihan sudah lunas; event kedaluwarsa diabaikan."
          : "Tagihan sudah berstatus kedaluwarsa.",
    };
  }

  return { hasil: "diabaikan", catatan: `Tipe event tidak dikenal: ${event.slice(0, 64)}` };
}

export type WebhookResult = {
  httpStatus: number;
  body: { ok: boolean; hasil?: HasilWebhook; error?: string };
};

const trunc = (v: unknown, n = 64) => (typeof v === "string" ? v.slice(0, n) : null);

/**
 * Memproses satu notifikasi gateway. Semua yang masuk dicatat di
 * webhook_events (audit), termasuk yang ditolak.
 *
 * Kode respons:
 *  - 400 body bukan JSON / skema salah
 *  - 401 institusi tidak dikenal ATAU signature salah (sengaja sama,
 *        agar kode institusi tidak bisa ditebak)
 *  - 200 diproses, duplikat, diabaikan, atau anomali (sudah dicatat; retry
 *        tidak akan mengubah hasil sehingga gateway tidak perlu mengulang)
 */
export async function processWebhook(
  rawBody: string,
  signature: string | null,
): Promise<WebhookResult> {
  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    // Tanpa institusi: boleh DITULIS (kebijakan untenanted_insert), tidak terbaca tenant mana pun.
    await db.insert(webhookEvents).values({
      payload: rawBody,
      signatureValid: false,
      hasil: "ditolak",
      catatan: "Body bukan JSON yang valid.",
    });
    return { httpStatus: 400, body: { ok: false, error: "invalid_json" } };
  }

  const kodeMentah = (json as { institusi?: unknown } | null)?.institusi;
  const kode = trunc(kodeMentah, 32);

  // Tenant belum terbukti di titik ini: pencarian lewat fungsi definer yang sempit.
  const inst = kode ? await findInstitutionByCode(kode) : undefined;

  if (!inst || !verifySignature(inst.hmac_secret, rawBody, signature)) {
    const baris = {
      institusiId: inst?.id ?? null,
      institusiKode: kode,
      eventId: trunc((json as { event_id?: unknown } | null)?.event_id, 128),
      tipe: trunc((json as { event?: unknown } | null)?.event),
      nomorTagihan: trunc((json as { nomor_tagihan?: unknown } | null)?.nomor_tagihan),
      payload: rawBody,
      signatureValid: false,
      hasil: "ditolak" as const,
      catatan: inst ? "Signature tidak valid." : "Institusi tidak dikenal.",
    };
    // Institusi dikenal: audit dicatat pada tenant itu (hanya INSERT; belum ada pembacaan data).
    if (inst) await withTenant(inst.id, (tx) => tx.insert(webhookEvents).values(baris));
    else await db.insert(webhookEvents).values(baris);
    return { httpStatus: 401, body: { ok: false, error: "invalid_signature" } };
  }

  // Dari titik ini pengirim sudah terbukti memegang secret institusi.
  const parsed = payloadSchema.safeParse(json);
  if (!parsed.success) {
    await withTenant(inst.id, (tx) =>
      tx.insert(webhookEvents).values({
        institusiId: inst.id,
        institusiKode: inst.kode,
        payload: rawBody,
        signatureValid: true,
        hasil: "ditolak",
        catatan: "Payload tidak sesuai skema.",
      }),
    );
    return { httpStatus: 400, body: { ok: false, error: "invalid_payload" } };
  }
  const p = parsed.data;

  return withTenant(inst.id, async (tx) => {
    const base = {
      institusiId: inst.id,
      institusiKode: inst.kode,
      eventId: p.event_id,
      tipe: p.event,
      nomorTagihan: p.nomor_tagihan,
      payload: rawBody,
      signatureValid: true,
    } as const;

    // Idempotensi: unique(event_key). Pengiriman paralel dengan event_id yang
    // sama saling menunggu di sini; yang kedua mendapat conflict.
    const [pertama] = await tx
      .insert(webhookEvents)
      .values({ ...base, eventKey: `${inst.id}:${p.event_id}`, hasil: "diproses" })
      .onConflictDoNothing({ target: webhookEvents.eventKey })
      .returning({ id: webhookEvents.id });

    if (!pertama) {
      await tx.insert(webhookEvents).values({
        ...base,
        hasil: "duplikat",
        catatan: "event_id sudah pernah diproses.",
      });
      return { httpStatus: 200, body: { ok: true, hasil: "duplikat" } };
    }

    const catat = (hasil: HasilWebhook, catatan?: string) =>
      tx
        .update(webhookEvents)
        .set({ hasil, catatan: catatan ?? null })
        .where(eq(webhookEvents.id, pertama.id));

    // Kunci baris tagihan: event berbeda untuk tagihan yang sama diproses
    // berurutan, sehingga hasil akhir tidak bergantung pada kecepatan.
    const [t] = await tx
      .select()
      .from(tagihan)
      .where(and(eq(tagihan.institusiId, inst.id), eq(tagihan.nomor, p.nomor_tagihan)))
      .for("update");

    if (!t) {
      await catat("diabaikan", "Nomor tagihan tidak ditemukan di institusi ini.");
      return { httpStatus: 200, body: { ok: true, hasil: "diabaikan" } };
    }

    const transisi = decideTransition({
      status: t.status,
      event: p.event,
      jumlahTagihan: t.jumlah,
      jumlahEvent: p.jumlah,
    });

    if (transisi.statusBaru) {
      const now = new Date();
      await tx
        .update(tagihan)
        .set({
          status: transisi.statusBaru,
          dibayarPada: transisi.statusBaru === "lunas" ? now : t.dibayarPada,
          updatedAt: now,
        })
        .where(and(eq(tagihan.institusiId, inst.id), eq(tagihan.id, t.id)));
    }

    await catat(transisi.hasil, transisi.catatan);
    return { httpStatus: 200, body: { ok: true, hasil: transisi.hasil } };
  });
}
