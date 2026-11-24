import { sql } from "drizzle-orm";
import type { Pool } from "pg";
import { db, pool, type Tx } from "./client";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let pemeriksaan: Promise<void> | undefined;

/**
 * Fail-closed: bila koneksi aplikasi ternyata superuser atau BYPASSRLS, RLS tidak
 * berlaku sama sekali dan isolasi tenant hanya bergantung pada filter di kode.
 * Lebih baik menolak berjalan daripada diam-diam kehilangan lapisan itu.
 */
export async function periksaPeranTanpaBypass(p: Pool): Promise<void> {
  const {
    rows: [r],
  } = await p.query<{ rolsuper: boolean; rolbypassrls: boolean; rolname: string }>(
    "select rolname, rolsuper, rolbypassrls from pg_roles where rolname = current_user",
  );
  if (!r || r.rolsuper || r.rolbypassrls) {
    throw new Error(
      `DATABASE_URL memakai peran "${r?.rolname}" yang melewati Row-Level Security. ` +
        "Gunakan peran portal_app (jalankan `npm run setup:env` lalu `npm run db:migrate`).",
    );
  }
}

/** Diperiksa sekali per proses; bila gagal, tidak di-cache supaya galat sementara bisa pulih. */
function pastikanRlsEfektif(): Promise<void> {
  pemeriksaan ??= periksaPeranTanpaBypass(pool).catch((e) => {
    pemeriksaan = undefined;
    throw e;
  });
  return pemeriksaan;
}

/**
 * Menjalankan `fn` dalam transaksi dengan konteks tenant. Postgres (RLS) hanya
 * menampilkan/menulis baris milik `institusiId`, apa pun query yang ditulis.
 * Konteks bersifat lokal-transaksi (set_config(..., true)), jadi tidak bocor ke
 * request lain yang memakai koneksi pool yang sama.
 */
export async function withTenant<T>(institusiId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (!UUID_RE.test(institusiId)) throw new Error("institusiId tidak valid.");
  await pastikanRlsEfektif();
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.institusi_id', ${institusiId}, true)`);
    return fn(tx);
  });
}

/* ------------------------------------------------------------------------- */
/* Pencarian SEBELUM tenant diketahui: lewat fungsi SECURITY DEFINER yang sempit */
/* ------------------------------------------------------------------------- */

export type UserLogin = {
  id: string;
  institusi_id: string;
  email: string;
  nama: string;
  role: "mahasiswa" | "admin_keuangan" | "admin_akademik" | "operator";
  password_hash: string;
};
export type UserSesi = {
  id: string;
  institusi_id: string;
  nama: string;
  email: string;
  role: UserLogin["role"];
  institusi_nama: string;
  institusi_kode: string;
};
export type InstitusiWebhook = { id: string; kode: string; nama: string; hmac_secret: string };
export type ApiKeyRow = { id: string; institusi_id: string; revoked_at: Date | null };

export async function cariUserByEmail(email: string): Promise<UserLogin | undefined> {
  const r = await db.execute<UserLogin>(sql`select * from auth_find_user_by_email(${email})`);
  return r.rows[0];
}

export async function cariUserById(id: string): Promise<UserSesi | undefined> {
  if (!UUID_RE.test(id)) return undefined;
  const r = await db.execute<UserSesi>(sql`select * from auth_find_user(${id}::uuid)`);
  return r.rows[0];
}

export async function cariInstitusiByKode(kode: string): Promise<InstitusiWebhook | undefined> {
  const r = await db.execute<InstitusiWebhook>(sql`select * from auth_find_institusi_by_kode(${kode})`);
  return r.rows[0];
}

export async function cariApiKeyByHash(hash: string): Promise<ApiKeyRow | undefined> {
  const r = await db.execute<ApiKeyRow>(sql`select * from auth_find_api_key(${hash})`);
  return r.rows[0];
}

export async function emailSudahDipakai(emails: string[]): Promise<Set<string>> {
  if (emails.length === 0) return new Set();
  // Drizzle memecah array JS menjadi beberapa parameter, jadi array dikirim sebagai SATU
  // literal array Postgres ('{"a","b"}') dengan escape \ dan ".
  const literal = `{${emails.map((e) => `"${e.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`).join(",")}}`;
  const r = await db.execute<{ auth_emails_taken: string }>(
    sql`select * from auth_emails_taken(${literal}::text[])`,
  );
  return new Set(r.rows.map((x) => x.auth_emails_taken));
}
