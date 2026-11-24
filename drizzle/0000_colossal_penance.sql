CREATE TYPE "public"."hari" AS ENUM('senin', 'selasa', 'rabu', 'kamis', 'jumat', 'sabtu');--> statement-breakpoint
CREATE TYPE "public"."hasil_webhook" AS ENUM('diproses', 'duplikat', 'diabaikan', 'anomali', 'ditolak');--> statement-breakpoint
CREATE TYPE "public"."role" AS ENUM('mahasiswa', 'admin_keuangan', 'admin_akademik', 'operator');--> statement-breakpoint
CREATE TYPE "public"."status_tagihan" AS ENUM('belum_bayar', 'lunas', 'kedaluwarsa');--> statement-breakpoint
CREATE TABLE "api_keys" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institusi_id" uuid NOT NULL,
	"nama_mitra" text NOT NULL,
	"prefix" text NOT NULL,
	"key_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	CONSTRAINT "api_keys_key_hash_unique" UNIQUE("key_hash")
);
--> statement-breakpoint
CREATE TABLE "institusi" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kode" text NOT NULL,
	"nama" text NOT NULL,
	"hmac_secret" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "institusi_kode_unique" UNIQUE("kode")
);
--> statement-breakpoint
CREATE TABLE "kelas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institusi_id" uuid NOT NULL,
	"semester_id" uuid NOT NULL,
	"kode" text NOT NULL,
	"mata_kuliah" text NOT NULL,
	"sks" integer NOT NULL,
	"kuota" integer NOT NULL,
	"terisi" integer DEFAULT 0 NOT NULL,
	"hari" "hari" NOT NULL,
	"jam_mulai" time NOT NULL,
	"jam_selesai" time NOT NULL,
	CONSTRAINT "kelas_inst_id_uq" UNIQUE("institusi_id","id"),
	CONSTRAINT "kelas_inst_semester_kode_uq" UNIQUE("institusi_id","semester_id","kode"),
	CONSTRAINT "kelas_kuota_ck" CHECK ("kelas"."terisi" >= 0 AND "kelas"."terisi" <= "kelas"."kuota"),
	CONSTRAINT "kelas_sks_ck" CHECK ("kelas"."sks" BETWEEN 1 AND 6),
	CONSTRAINT "kelas_jam_ck" CHECK ("kelas"."jam_mulai" < "kelas"."jam_selesai")
);
--> statement-breakpoint
CREATE TABLE "krs_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institusi_id" uuid NOT NULL,
	"mahasiswa_id" uuid NOT NULL,
	"kelas_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "krs_mhs_kelas_uq" UNIQUE("mahasiswa_id","kelas_id")
);
--> statement-breakpoint
CREATE TABLE "mahasiswa" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institusi_id" uuid NOT NULL,
	"user_id" uuid,
	"nim" text NOT NULL,
	"nama" text NOT NULL,
	"email" text NOT NULL,
	"prodi" text NOT NULL,
	"angkatan" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mahasiswa_inst_id_uq" UNIQUE("institusi_id","id"),
	CONSTRAINT "mahasiswa_inst_nim_uq" UNIQUE("institusi_id","nim")
);
--> statement-breakpoint
CREATE TABLE "periode_krs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institusi_id" uuid NOT NULL,
	"semester_id" uuid NOT NULL,
	"mulai" timestamp with time zone NOT NULL,
	"selesai" timestamp with time zone NOT NULL,
	CONSTRAINT "periode_inst_semester_uq" UNIQUE("institusi_id","semester_id"),
	CONSTRAINT "periode_rentang_ck" CHECK ("periode_krs"."mulai" < "periode_krs"."selesai")
);
--> statement-breakpoint
CREATE TABLE "semester" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institusi_id" uuid NOT NULL,
	"kode" text NOT NULL,
	"nama" text NOT NULL,
	"is_berjalan" boolean DEFAULT false NOT NULL,
	CONSTRAINT "semester_inst_id_uq" UNIQUE("institusi_id","id"),
	CONSTRAINT "semester_inst_kode_uq" UNIQUE("institusi_id","kode")
);
--> statement-breakpoint
CREATE TABLE "tagihan" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institusi_id" uuid NOT NULL,
	"mahasiswa_id" uuid NOT NULL,
	"semester_id" uuid NOT NULL,
	"nomor" text NOT NULL,
	"jumlah" integer NOT NULL,
	"status" "status_tagihan" DEFAULT 'belum_bayar' NOT NULL,
	"jatuh_tempo" timestamp with time zone NOT NULL,
	"dibayar_pada" timestamp with time zone,
	"gateway_ref" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tagihan_inst_id_uq" UNIQUE("institusi_id","id"),
	CONSTRAINT "tagihan_inst_nomor_uq" UNIQUE("institusi_id","nomor"),
	CONSTRAINT "tagihan_mhs_semester_uq" UNIQUE("mahasiswa_id","semester_id"),
	CONSTRAINT "tagihan_jumlah_ck" CHECK ("tagihan"."jumlah" > 0)
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institusi_id" uuid NOT NULL,
	"email" text NOT NULL,
	"nama" text NOT NULL,
	"role" "role" NOT NULL,
	"password_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email"),
	CONSTRAINT "users_inst_id_uq" UNIQUE("institusi_id","id")
);
--> statement-breakpoint
CREATE TABLE "webhook_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"institusi_id" uuid,
	"institusi_kode" text,
	"event_id" text,
	"event_key" text,
	"tipe" text,
	"nomor_tagihan" text,
	"payload" text NOT NULL,
	"signature_valid" boolean NOT NULL,
	"hasil" "hasil_webhook" NOT NULL,
	"catatan" text,
	"diterima_pada" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "webhook_events_event_key_unique" UNIQUE("event_key")
);
--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_institusi_id_institusi_id_fk" FOREIGN KEY ("institusi_id") REFERENCES "public"."institusi"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kelas" ADD CONSTRAINT "kelas_institusi_id_institusi_id_fk" FOREIGN KEY ("institusi_id") REFERENCES "public"."institusi"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kelas" ADD CONSTRAINT "kelas_semester_fk" FOREIGN KEY ("institusi_id","semester_id") REFERENCES "public"."semester"("institusi_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "krs_item" ADD CONSTRAINT "krs_item_institusi_id_institusi_id_fk" FOREIGN KEY ("institusi_id") REFERENCES "public"."institusi"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "krs_item" ADD CONSTRAINT "krs_mahasiswa_fk" FOREIGN KEY ("institusi_id","mahasiswa_id") REFERENCES "public"."mahasiswa"("institusi_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "krs_item" ADD CONSTRAINT "krs_kelas_fk" FOREIGN KEY ("institusi_id","kelas_id") REFERENCES "public"."kelas"("institusi_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mahasiswa" ADD CONSTRAINT "mahasiswa_institusi_id_institusi_id_fk" FOREIGN KEY ("institusi_id") REFERENCES "public"."institusi"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mahasiswa" ADD CONSTRAINT "mahasiswa_user_fk" FOREIGN KEY ("institusi_id","user_id") REFERENCES "public"."users"("institusi_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "periode_krs" ADD CONSTRAINT "periode_krs_institusi_id_institusi_id_fk" FOREIGN KEY ("institusi_id") REFERENCES "public"."institusi"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "periode_krs" ADD CONSTRAINT "periode_semester_fk" FOREIGN KEY ("institusi_id","semester_id") REFERENCES "public"."semester"("institusi_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "semester" ADD CONSTRAINT "semester_institusi_id_institusi_id_fk" FOREIGN KEY ("institusi_id") REFERENCES "public"."institusi"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tagihan" ADD CONSTRAINT "tagihan_institusi_id_institusi_id_fk" FOREIGN KEY ("institusi_id") REFERENCES "public"."institusi"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tagihan" ADD CONSTRAINT "tagihan_mahasiswa_fk" FOREIGN KEY ("institusi_id","mahasiswa_id") REFERENCES "public"."mahasiswa"("institusi_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tagihan" ADD CONSTRAINT "tagihan_semester_fk" FOREIGN KEY ("institusi_id","semester_id") REFERENCES "public"."semester"("institusi_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_institusi_id_institusi_id_fk" FOREIGN KEY ("institusi_id") REFERENCES "public"."institusi"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_events" ADD CONSTRAINT "webhook_events_institusi_id_institusi_id_fk" FOREIGN KEY ("institusi_id") REFERENCES "public"."institusi"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "api_keys_inst_idx" ON "api_keys" USING btree ("institusi_id");--> statement-breakpoint
CREATE INDEX "krs_kelas_idx" ON "krs_item" USING btree ("kelas_id");--> statement-breakpoint
CREATE UNIQUE INDEX "semester_berjalan_uq" ON "semester" USING btree ("institusi_id") WHERE "semester"."is_berjalan";--> statement-breakpoint
CREATE INDEX "tagihan_inst_status_idx" ON "tagihan" USING btree ("institusi_id","status");--> statement-breakpoint
CREATE INDEX "webhook_events_inst_idx" ON "webhook_events" USING btree ("institusi_id","diterima_pada");