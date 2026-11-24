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
  "student",
  "finance_admin",
  "academic_admin",
  "operator",
]);
export const invoiceStatusEnum = pgEnum("invoice_status", [
  "unpaid",
  "paid",
  "expired",
]);
export const weekdayEnum = pgEnum("weekday", [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
]);
export const webhookResultEnum = pgEnum("webhook_result", [
  "processed",
  "duplicate",
  "ignored",
  "anomaly",
  "rejected",
]);

const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const institutions = pgTable("institutions", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  /** Secret HMAC milik institusi ini. Tidak pernah dikirim ke klien. */
  hmacSecret: text("hmac_secret").notNull(),
  createdAt: createdAt(),
});

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id),
    email: text("email").notNull().unique(),
    name: text("name").notNull(),
    role: roleEnum("role").notNull(),
    passwordHash: text("password_hash").notNull(),
    createdAt: createdAt(),
  },
  (t) => [unique("users_inst_id_uq").on(t.institutionId, t.id)],
);

export const students = pgTable(
  "students",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id),
    userId: uuid("user_id"),
    studentNumber: text("student_number").notNull(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    studyProgram: text("study_program").notNull(),
    cohortYear: integer("cohort_year").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("students_inst_id_uq").on(t.institutionId, t.id),
    unique("students_inst_student_number_uq").on(t.institutionId, t.studentNumber),
    foreignKey({
      name: "students_user_fk",
      columns: [t.institutionId, t.userId],
      foreignColumns: [users.institutionId, users.id],
    }),
  ],
);

export const semesters = pgTable(
  "semesters",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id),
    code: text("code").notNull(),
    name: text("name").notNull(),
    isCurrent: boolean("is_current").notNull().default(false),
  },
  (t) => [
    unique("semesters_inst_id_uq").on(t.institutionId, t.id),
    unique("semesters_inst_code_uq").on(t.institutionId, t.code),
    // Maksimal satu semester berjalan per institusi.
    uniqueIndex("semesters_current_uq")
      .on(t.institutionId)
      .where(sql`${t.isCurrent}`),
  ],
);

export const invoices = pgTable(
  "invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id),
    studentId: uuid("student_id").notNull(),
    semesterId: uuid("semester_id").notNull(),
    /** Unik per institusi, boleh sama di institusi lain. */
    number: text("number").notNull(),
    amount: integer("amount").notNull(),
    status: invoiceStatusEnum("status").notNull().default("unpaid"),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    gatewayRef: text("gateway_ref"),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique("invoices_inst_id_uq").on(t.institutionId, t.id),
    unique("invoices_inst_number_uq").on(t.institutionId, t.number),
    unique("invoices_student_semester_uq").on(t.studentId, t.semesterId),
    check("invoices_amount_ck", sql`${t.amount} > 0`),
    foreignKey({
      name: "invoices_student_fk",
      columns: [t.institutionId, t.studentId],
      foreignColumns: [students.institutionId, students.id],
    }),
    foreignKey({
      name: "invoices_semester_fk",
      columns: [t.institutionId, t.semesterId],
      foreignColumns: [semesters.institutionId, semesters.id],
    }),
    index("invoices_inst_status_idx").on(t.institutionId, t.status),
  ],
);

/** Audit: SEMUA notifikasi yang diterima endpoint webhook dicatat di sini. */
export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    institutionId: uuid("institution_id").references(() => institutions.id),
    institutionCode: text("institution_code"),
    eventId: text("event_id"),
    /**
     * Kunci idempotensi `${institusiId}:${eventId}`. Hanya diisi pada
     * pengiriman PERTAMA yang bertanda tangan valid. Pengiriman berikutnya
     * (duplikat) dicatat dengan event_key NULL dan hasil = 'duplicate'.
     * Event dengan signature tidak valid tidak pernah mengisi kolom ini,
     * sehingga penyerang tidak bisa "memblokir" event_id yang sah.
     */
    eventKey: text("event_key").unique(),
    type: text("type"),
    invoiceNumber: text("invoice_number"),
    /** Raw body persis seperti yang diterima. */
    payload: text("payload").notNull(),
    signatureValid: boolean("signature_valid").notNull(),
    result: webhookResultEnum("result").notNull(),
    note: text("note"),
    receivedAt: timestamp("received_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("webhook_events_inst_idx").on(t.institutionId, t.receivedAt)],
);

export const classes = pgTable(
  "classes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id),
    semesterId: uuid("semester_id").notNull(),
    code: text("code").notNull(),
    courseName: text("course_name").notNull(),
    credits: integer("credits").notNull(),
    quota: integer("quota").notNull(),
    /** Jumlah peserta. Diubah hanya lewat UPDATE atomik di service KRS. */
    enrolledCount: integer("enrolled_count").notNull().default(0),
    weekday: weekdayEnum("weekday").notNull(),
    startTime: time("start_time").notNull(),
    endTime: time("end_time").notNull(),
  },
  (t) => [
    unique("classes_inst_id_uq").on(t.institutionId, t.id),
    unique("classes_inst_semester_code_uq").on(t.institutionId, t.semesterId, t.code),
    // Jaring pengaman terakhir: peserta tidak boleh melebihi kuota.
    check("classes_quota_ck", sql`${t.enrolledCount} >= 0 AND ${t.enrolledCount} <= ${t.quota}`),
    check("classes_credits_ck", sql`${t.credits} BETWEEN 1 AND 6`),
    check("classes_time_ck", sql`${t.startTime} < ${t.endTime}`),
    foreignKey({
      name: "classes_semester_fk",
      columns: [t.institutionId, t.semesterId],
      foreignColumns: [semesters.institutionId, semesters.id],
    }),
  ],
);

export const enrollmentPeriods = pgTable(
  "enrollment_periods",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id),
    semesterId: uuid("semester_id").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    unique("enrollment_periods_inst_semester_uq").on(t.institutionId, t.semesterId),
    check("enrollment_periods_range_ck", sql`${t.startsAt} < ${t.endsAt}`),
    foreignKey({
      name: "enrollment_periods_semester_fk",
      columns: [t.institutionId, t.semesterId],
      foreignColumns: [semesters.institutionId, semesters.id],
    }),
  ],
);

export const enrollmentItems = pgTable(
  "enrollment_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id),
    studentId: uuid("student_id").notNull(),
    classId: uuid("class_id").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("enrollment_items_student_class_uq").on(t.studentId, t.classId),
    foreignKey({
      name: "enrollment_items_student_fk",
      columns: [t.institutionId, t.studentId],
      foreignColumns: [students.institutionId, students.id],
    }),
    foreignKey({
      name: "enrollment_items_class_fk",
      columns: [t.institutionId, t.classId],
      foreignColumns: [classes.institutionId, classes.id],
    }),
    index("enrollment_items_class_idx").on(t.classId),
  ],
);

export const apiKeys = pgTable(
  "api_keys",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id),
    partnerName: text("partner_name").notNull(),
    /** 11 karakter pertama key (`mk_` + 8 karakter), untuk dikenali di UI. Bukan rahasia. */
    prefix: text("prefix").notNull(),
    /** SHA-256 dari key lengkap. Key asli tidak pernah disimpan. */
    keyHash: text("key_hash").notNull().unique(),
    createdAt: createdAt(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (t) => [index("api_keys_inst_idx").on(t.institutionId)],
);
