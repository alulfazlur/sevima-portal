import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { dbAdmin } from "@/db/admin";
import {
  institusi,
  kelas,
  mahasiswa,
  periodeKrs,
  semester,
  tagihan,
  users,
} from "@/db/schema";
import type { Ctx, Role } from "@/server/core";
import { signPayload } from "@/server/webhook";

export async function resetDb() {
  await dbAdmin.execute(sql`
    TRUNCATE webhook_events, krs_item, api_keys, tagihan, kelas, periode_krs,
             mahasiswa, semester, users, institusi RESTART IDENTITY CASCADE
  `);
}

export async function seedInstitution(kode: string) {
  const secret = `secret-${kode}-${randomUUID()}`;
  const [row] = await dbAdmin
    .insert(institusi)
    .values({ kode, nama: `Kampus ${kode}`, hmacSecret: secret })
    .returning();
  return { ...row, secret };
}

export async function seedSemester(institusiId: string, berjalan = true) {
  const [row] = await dbAdmin
    .insert(semester)
    .values({
      institusiId,
      kode: `S-${randomUUID().slice(0, 6)}`,
      nama: "Ganjil 2026/2027",
      isBerjalan: berjalan,
    })
    .returning();
  return row;
}

const HARI_MS = 86_400_000;

export async function seedPeriod(
  institusiId: string,
  semesterId: string,
  status: "buka" | "belum" | "tutup" = "buka",
) {
  const now = Date.now();
  const [mulai, selesai] =
    status === "buka"
      ? [now - HARI_MS, now + HARI_MS]
      : status === "belum"
        ? [now + HARI_MS, now + 2 * HARI_MS]
        : [now - 2 * HARI_MS, now - HARI_MS];
  const [row] = await dbAdmin
    .insert(periodeKrs)
    .values({ institusiId, semesterId, mulai: new Date(mulai), selesai: new Date(selesai) })
    .returning();
  return row;
}

export async function seedUser(institusiId: string, role: Role): Promise<Ctx> {
  const [u] = await dbAdmin
    .insert(users)
    .values({
      institusiId,
      role,
      email: `${role}-${randomUUID()}@test.local`,
      nama: `Test ${role}`,
      passwordHash: "x",
    })
    .returning();
  return { institusiId, userId: u.id, role };
}

export async function seedStudent(institusiId: string, nim = randomUUID().slice(0, 8)) {
  const ctx = await seedUser(institusiId, "mahasiswa");
  const [m] = await dbAdmin
    .insert(mahasiswa)
    .values({
      institusiId,
      userId: ctx.userId,
      nim,
      nama: `Mhs ${nim}`,
      email: `${nim}@test.local`,
      prodi: "Informatika",
      angkatan: 2026,
    })
    .returning();
  return { ctx, mahasiswa: m };
}

export async function seedInvoice(
  institusiId: string,
  mahasiswaId: string,
  semesterId: string,
  opts: { nomor?: string; status?: "belum_bayar" | "lunas" | "kedaluwarsa"; jumlah?: number } = {},
) {
  const [row] = await dbAdmin
    .insert(tagihan)
    .values({
      institusiId,
      mahasiswaId,
      semesterId,
      nomor: opts.nomor ?? `UKT-${randomUUID().slice(0, 8)}`,
      jumlah: opts.jumlah ?? 5_000_000,
      status: opts.status ?? "belum_bayar",
      jatuhTempo: new Date(Date.now() + 7 * HARI_MS),
    })
    .returning();
  return row;
}

export async function seedClass(
  institusiId: string,
  semesterId: string,
  opts: { kode?: string; kuota?: number; sks?: number } = {},
) {
  const [row] = await dbAdmin
    .insert(kelas)
    .values({
      institusiId,
      semesterId,
      kode: opts.kode ?? `MK-${randomUUID().slice(0, 6)}`,
      mataKuliah: "Mata Kuliah Uji",
      sks: opts.sks ?? 3,
      kuota: opts.kuota ?? 30,
      hari: "senin",
      jamMulai: "08:00",
      jamSelesai: "10:00",
    })
    .returning();
  return row;
}

/** Satu kampus lengkap: semester berjalan, periode KRS terbuka, admin, kelas. */
export async function seedCampus(kode: string, periode: "buka" | "belum" | "tutup" = "buka") {
  const inst = await seedInstitution(kode);
  const sem = await seedSemester(inst.id);
  const per = await seedPeriod(inst.id, sem.id, periode);
  return { inst, sem, per };
}

/** Membuat body + signature webhook seperti yang dilakukan gateway. */
export function buildWebhook(
  secret: string,
  p: {
    institusi: string;
    nomor: string;
    event?: string;
    eventId?: string;
    jumlah?: number;
  },
) {
  const raw = JSON.stringify({
    event_id: p.eventId ?? `evt_${randomUUID()}`,
    event: p.event ?? "payment.success",
    institusi: p.institusi,
    nomor_tagihan: p.nomor,
    ...(p.jumlah !== undefined ? { jumlah: p.jumlah } : {}),
  });
  return { raw, signature: signPayload(secret, raw) };
}
