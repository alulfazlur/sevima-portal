import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/**
 * Multi-tenant: SETIAP tabel data punya institusi_id.
 * Relasi antar tabel memakai FK komposit (institusi_id, id) supaya baris
 * milik institusi A secara fisik tidak bisa menunjuk baris milik institusi B,
 * walaupun ada bug di kode aplikasi.
 */

export const roleEnum = pgEnum("role", [
  "mahasiswa",
  "admin_keuangan",
  "admin_akademik",
  "operator",
]);
export const statusTagihanEnum = pgEnum("status_tagihan", [
  "belum_bayar",
  "lunas",
  "kedaluwarsa",
]);
export const hariEnum = pgEnum("hari", [
  "senin",
  "selasa",
  "rabu",
  "kamis",
  "jumat",
  "sabtu",
]);
export const hasilWebhookEnum = pgEnum("hasil_webhook", [
  "diproses",
  "duplikat",
  "diabaikan",
  "anomali",
  "ditolak",
]);

const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const institusi = pgTable("institusi", {
  id: uuid("id").primaryKey().defaultRandom(),
  kode: text("kode").notNull().unique(),
  nama: text("nama").notNull(),
  /** Secret HMAC milik institusi ini. Tidak pernah dikirim ke klien. */
  hmacSecret: text("hmac_secret").notNull(),
  createdAt: createdAt(),
});

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    institusiId: uuid("institusi_id")
      .notNull()
      .references(() => institusi.id),
    email: text("email").notNull().unique(),
    nama: text("nama").notNull(),
    role: roleEnum("role").notNull(),
    passwordHash: text("password_hash").notNull(),
    createdAt: createdAt(),
  },
  (t) => [unique("users_inst_id_uq").on(t.institusiId, t.id)],
);

export const mahasiswa = pgTable(
  "mahasiswa",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    institusiId: uuid("institusi_id")
      .notNull()
      .references(() => institusi.id),
    userId: uuid("user_id"),
    nim: text("nim").notNull(),
    nama: text("nama").notNull(),
    email: text("email").notNull(),
    prodi: text("prodi").notNull(),
    angkatan: integer("angkatan").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("mahasiswa_inst_id_uq").on(t.institusiId, t.id),
    unique("mahasiswa_inst_nim_uq").on(t.institusiId, t.nim),
    foreignKey({
      name: "mahasiswa_user_fk",
      columns: [t.institusiId, t.userId],
      foreignColumns: [users.institusiId, users.id],
    }),
  ],
);

export const semester = pgTable(
  "semester",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    institusiId: uuid("institusi_id")
      .notNull()
      .references(() => institusi.id),
    kode: text("kode").notNull(),
    nama: text("nama").notNull(),
    isBerjalan: boolean("is_berjalan").notNull().default(false),
  },
  (t) => [
    unique("semester_inst_id_uq").on(t.institusiId, t.id),
    unique("semester_inst_kode_uq").on(t.institusiId, t.kode),
    // Maksimal satu semester berjalan per institusi.
    uniqueIndex("semester_berjalan_uq")
      .on(t.institusiId)
      .where(sql`${t.isBerjalan}`),
  ],
);

export const tagihan = pgTable(
  "tagihan",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    institusiId: uuid("institusi_id")
      .notNull()
      .references(() => institusi.id),
    mahasiswaId: uuid("mahasiswa_id").notNull(),
    semesterId: uuid("semester_id").notNull(),
    /** Unik per institusi, boleh sama di institusi lain. */
    nomor: text("nomor").notNull(),
    jumlah: integer("jumlah").notNull(),
    status: statusTagihanEnum("status").notNull().default("belum_bayar"),
    jatuhTempo: timestamp("jatuh_tempo", { withTimezone: true }).notNull(),
    dibayarPada: timestamp("dibayar_pada", { withTimezone: true }),
    gatewayRef: text("gateway_ref"),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique("tagihan_inst_id_uq").on(t.institusiId, t.id),
    unique("tagihan_inst_nomor_uq").on(t.institusiId, t.nomor),
    unique("tagihan_mhs_semester_uq").on(t.mahasiswaId, t.semesterId),
    check("tagihan_jumlah_ck", sql`${t.jumlah} > 0`),
    foreignKey({
      name: "tagihan_mahasiswa_fk",
      columns: [t.institusiId, t.mahasiswaId],
      foreignColumns: [mahasiswa.institusiId, mahasiswa.id],
    }),
    foreignKey({
      name: "tagihan_semester_fk",
      columns: [t.institusiId, t.semesterId],
      foreignColumns: [semester.institusiId, semester.id],
    }),
    index("tagihan_inst_status_idx").on(t.institusiId, t.status),
  ],
);

/** Audit: SEMUA notifikasi yang diterima endpoint webhook dicatat di sini. */
export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    institusiId: uuid("institusi_id").references(() => institusi.id),
    institusiKode: text("institusi_kode"),
    eventId: text("event_id"),
    /**
     * Kunci idempotensi `${institusiId}:${eventId}`. Hanya diisi pada
     * pengiriman PERTAMA yang bertanda tangan valid. Pengiriman berikutnya
     * (duplikat) dicatat dengan event_key NULL dan hasil = 'duplikat'.
     * Event dengan signature tidak valid tidak pernah mengisi kolom ini,
     * sehingga penyerang tidak bisa "memblokir" event_id yang sah.
     */
    eventKey: text("event_key").unique(),
    tipe: text("tipe"),
    nomorTagihan: text("nomor_tagihan"),
    /** Raw body persis seperti yang diterima. */
    payload: text("payload").notNull(),
    signatureValid: boolean("signature_valid").notNull(),
    hasil: hasilWebhookEnum("hasil").notNull(),
    catatan: text("catatan"),
    diterimaPada: timestamp("diterima_pada", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("webhook_events_inst_idx").on(t.institusiId, t.diterimaPada)],
);

export const kelas = pgTable(
  "kelas",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    institusiId: uuid("institusi_id")
      .notNull()
      .references(() => institusi.id),
    semesterId: uuid("semester_id").notNull(),
    kode: text("kode").notNull(),
    mataKuliah: text("mata_kuliah").notNull(),
    sks: integer("sks").notNull(),
    kuota: integer("kuota").notNull(),
    /** Jumlah peserta. Diubah hanya lewat UPDATE atomik di service KRS. */
    terisi: integer("terisi").notNull().default(0),
    hari: hariEnum("hari").notNull(),
    jamMulai: time("jam_mulai").notNull(),
    jamSelesai: time("jam_selesai").notNull(),
  },
  (t) => [
    unique("kelas_inst_id_uq").on(t.institusiId, t.id),
    unique("kelas_inst_semester_kode_uq").on(t.institusiId, t.semesterId, t.kode),
    // Jaring pengaman terakhir: peserta tidak boleh melebihi kuota.
    check("kelas_kuota_ck", sql`${t.terisi} >= 0 AND ${t.terisi} <= ${t.kuota}`),
    check("kelas_sks_ck", sql`${t.sks} BETWEEN 1 AND 6`),
    check("kelas_jam_ck", sql`${t.jamMulai} < ${t.jamSelesai}`),
    foreignKey({
      name: "kelas_semester_fk",
      columns: [t.institusiId, t.semesterId],
      foreignColumns: [semester.institusiId, semester.id],
    }),
  ],
);

export const periodeKrs = pgTable(
  "periode_krs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    institusiId: uuid("institusi_id")
      .notNull()
      .references(() => institusi.id),
    semesterId: uuid("semester_id").notNull(),
    mulai: timestamp("mulai", { withTimezone: true }).notNull(),
    selesai: timestamp("selesai", { withTimezone: true }).notNull(),
  },
  (t) => [
    unique("periode_inst_semester_uq").on(t.institusiId, t.semesterId),
    check("periode_rentang_ck", sql`${t.mulai} < ${t.selesai}`),
    foreignKey({
      name: "periode_semester_fk",
      columns: [t.institusiId, t.semesterId],
      foreignColumns: [semester.institusiId, semester.id],
    }),
  ],
);

export const krsItem = pgTable(
  "krs_item",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    institusiId: uuid("institusi_id")
      .notNull()
      .references(() => institusi.id),
    mahasiswaId: uuid("mahasiswa_id").notNull(),
    kelasId: uuid("kelas_id").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("krs_mhs_kelas_uq").on(t.mahasiswaId, t.kelasId),
    foreignKey({
      name: "krs_mahasiswa_fk",
      columns: [t.institusiId, t.mahasiswaId],
      foreignColumns: [mahasiswa.institusiId, mahasiswa.id],
    }),
    foreignKey({
      name: "krs_kelas_fk",
      columns: [t.institusiId, t.kelasId],
      foreignColumns: [kelas.institusiId, kelas.id],
    }),
    index("krs_kelas_idx").on(t.kelasId),
  ],
);

export const apiKeys = pgTable(
  "api_keys",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    institusiId: uuid("institusi_id")
      .notNull()
      .references(() => institusi.id),
    namaMitra: text("nama_mitra").notNull(),
    /** 11 karakter pertama key (`mk_` + 8 karakter), untuk dikenali di UI. Bukan rahasia. */
    prefix: text("prefix").notNull(),
    /** SHA-256 dari key lengkap. Key asli tidak pernah disimpan. */
    keyHash: text("key_hash").notNull().unique(),
    createdAt: createdAt(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (t) => [index("api_keys_inst_idx").on(t.institusiId)],
);
