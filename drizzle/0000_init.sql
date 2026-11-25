CREATE TYPE "public"."invoice_status" AS ENUM('unpaid', 'paid', 'expired');--> statement-breakpoint
CREATE TYPE "public"."role" AS ENUM('student', 'finance_admin', 'academic_admin', 'operator');--> statement-breakpoint
CREATE TYPE "public"."webhook_result" AS ENUM('processed', 'duplicate', 'ignored', 'anomaly', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."weekday" AS ENUM('monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday');--> statement-breakpoint
CREATE TABLE "api_keys" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institution_id" uuid NOT NULL,
	"partner_name" text NOT NULL,
	"prefix" text NOT NULL,
	"key_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	CONSTRAINT "api_keys_key_hash_unique" UNIQUE("key_hash")
);
--> statement-breakpoint
CREATE TABLE "classes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institution_id" uuid NOT NULL,
	"semester_id" uuid NOT NULL,
	"code" text NOT NULL,
	"course_name" text NOT NULL,
	"credits" integer NOT NULL,
	"quota" integer NOT NULL,
	"enrolled_count" integer DEFAULT 0 NOT NULL,
	"weekday" "weekday" NOT NULL,
	"start_time" time NOT NULL,
	"end_time" time NOT NULL,
	CONSTRAINT "classes_inst_id_uq" UNIQUE("institution_id","id"),
	CONSTRAINT "classes_inst_semester_code_uq" UNIQUE("institution_id","semester_id","code"),
	CONSTRAINT "classes_quota_ck" CHECK ("classes"."enrolled_count" >= 0 AND "classes"."enrolled_count" <= "classes"."quota"),
	CONSTRAINT "classes_credits_ck" CHECK ("classes"."credits" BETWEEN 1 AND 6),
	CONSTRAINT "classes_time_ck" CHECK ("classes"."start_time" < "classes"."end_time")
);
--> statement-breakpoint
CREATE TABLE "enrollment_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institution_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"class_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "enrollment_items_student_class_uq" UNIQUE("student_id","class_id")
);
--> statement-breakpoint
CREATE TABLE "enrollment_periods" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institution_id" uuid NOT NULL,
	"semester_id" uuid NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	CONSTRAINT "enrollment_periods_inst_semester_uq" UNIQUE("institution_id","semester_id"),
	CONSTRAINT "enrollment_periods_range_ck" CHECK ("enrollment_periods"."starts_at" < "enrollment_periods"."ends_at")
);
--> statement-breakpoint
CREATE TABLE "institutions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"hmac_secret" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "institutions_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institution_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"semester_id" uuid NOT NULL,
	"number" text NOT NULL,
	"amount" integer NOT NULL,
	"status" "invoice_status" DEFAULT 'unpaid' NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"paid_at" timestamp with time zone,
	"gateway_ref" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoices_inst_id_uq" UNIQUE("institution_id","id"),
	CONSTRAINT "invoices_inst_number_uq" UNIQUE("institution_id","number"),
	CONSTRAINT "invoices_student_semester_uq" UNIQUE("student_id","semester_id"),
	CONSTRAINT "invoices_amount_ck" CHECK ("invoices"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "semesters" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institution_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"is_current" boolean DEFAULT false NOT NULL,
	CONSTRAINT "semesters_inst_id_uq" UNIQUE("institution_id","id"),
	CONSTRAINT "semesters_inst_code_uq" UNIQUE("institution_id","code")
);
--> statement-breakpoint
CREATE TABLE "students" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institution_id" uuid NOT NULL,
	"user_id" uuid,
	"student_number" text NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"study_program" text NOT NULL,
	"cohort_year" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "students_inst_id_uq" UNIQUE("institution_id","id"),
	CONSTRAINT "students_inst_student_number_uq" UNIQUE("institution_id","student_number")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institution_id" uuid NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"role" "role" NOT NULL,
	"password_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email"),
	CONSTRAINT "users_inst_id_uq" UNIQUE("institution_id","id")
);
--> statement-breakpoint
CREATE TABLE "webhook_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"institution_id" uuid,
	"institution_code" text,
	"event_id" text,
	"event_key" text,
	"type" text,
	"invoice_number" text,
	"payload" text NOT NULL,
	"signature_valid" boolean NOT NULL,
	"result" "webhook_result" NOT NULL,
	"note" text,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "webhook_events_event_key_unique" UNIQUE("event_key")
);
--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "public"."institutions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "classes" ADD CONSTRAINT "classes_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "public"."institutions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "classes" ADD CONSTRAINT "classes_semester_fk" FOREIGN KEY ("institution_id","semester_id") REFERENCES "public"."semesters"("institution_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enrollment_items" ADD CONSTRAINT "enrollment_items_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "public"."institutions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enrollment_items" ADD CONSTRAINT "enrollment_items_student_fk" FOREIGN KEY ("institution_id","student_id") REFERENCES "public"."students"("institution_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enrollment_items" ADD CONSTRAINT "enrollment_items_class_fk" FOREIGN KEY ("institution_id","class_id") REFERENCES "public"."classes"("institution_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enrollment_periods" ADD CONSTRAINT "enrollment_periods_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "public"."institutions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enrollment_periods" ADD CONSTRAINT "enrollment_periods_semester_fk" FOREIGN KEY ("institution_id","semester_id") REFERENCES "public"."semesters"("institution_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "public"."institutions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_student_fk" FOREIGN KEY ("institution_id","student_id") REFERENCES "public"."students"("institution_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_semester_fk" FOREIGN KEY ("institution_id","semester_id") REFERENCES "public"."semesters"("institution_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "semesters" ADD CONSTRAINT "semesters_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "public"."institutions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "students" ADD CONSTRAINT "students_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "public"."institutions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "students" ADD CONSTRAINT "students_user_fk" FOREIGN KEY ("institution_id","user_id") REFERENCES "public"."users"("institution_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "public"."institutions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_events" ADD CONSTRAINT "webhook_events_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "public"."institutions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "api_keys_inst_idx" ON "api_keys" USING btree ("institution_id");--> statement-breakpoint
CREATE INDEX "enrollment_items_class_idx" ON "enrollment_items" USING btree ("class_id");--> statement-breakpoint
CREATE INDEX "invoices_inst_status_idx" ON "invoices" USING btree ("institution_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "semesters_current_uq" ON "semesters" USING btree ("institution_id") WHERE "semesters"."is_current";--> statement-breakpoint
CREATE INDEX "webhook_events_inst_idx" ON "webhook_events" USING btree ("institution_id","received_at");