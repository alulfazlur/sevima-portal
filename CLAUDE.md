# Project: Portal Akademik Terpadu (UKT + KRS)

## Deskripsi singkat
Aplikasi web fullstack multi-kampus (satu database PostgreSQL) yang menghubungkan pembayaran UKT dan
pengisian KRS. Mahasiswa membayar UKT lewat mock payment gateway; webhook memperbarui status tagihan;
KRS hanya terbuka bila UKT semester berjalan **lunas**. Ada admin keuangan, admin akademik, operator
kampus (import mahasiswa + API key mitra), dan API read-only untuk mitra.

## Stack dan cara menjalankan
- Next.js 16 (App Router) + TypeScript, Tailwind v4, shadcn/ui (berbasis Base UI), Drizzle ORM, PostgreSQL, Zod,
  iron-session, bcryptjs, Vitest.
- **Next 16 berbeda dari yang umum diketahui.** Baca `node_modules/next/dist/docs/` sebelum memakai API Next
  (lihat AGENTS.md). Contoh: `params`/`searchParams` adalah Promise, `middleware` bernama `proxy`.
- Setup: `npm run setup:env` → `docker compose up -d db` → `npm run db:migrate && npm run db:seed` → `npm run dev`.
- Dua koneksi database: `DATABASE_ADMIN_URL` (pemilik, melewati RLS: migrasi/seed/test) dan `DATABASE_URL` (peran `portal_app`, tunduk RLS: aplikasi).
- Test: `npm test` (butuh Postgres di `TEST_DATABASE_URL`, database harus bernama `*test*`).
- E2E: `npm run e2e` (Playwright; database khusus `sevima_e2e`, server :3100). Pertama kali: `npx playwright install chromium`.
- Semua perintah ada di README.md.

## Arsitektur singkat
```
src/db/        schema.ts (Drizzle), migrasi di /drizzle, seed.ts
src/server/    LOGIKA BISNIS (tanpa Next/React): webhook, enrollment, invoices, academic, import, apikeys, gateway
src/lib/       auth (sesi + requireUser), format, flags
src/app/       halaman + server actions + route handler (/api/webhooks/gateway, /api/v1/*)
tests/         Vitest melawan Postgres sungguhan
```
Alur: halaman/server action → `requireUser(role)` → `Ctx` → fungsi di `src/server/*` → Drizzle.
UI tidak berisi aturan bisnis; semua aturan ada di `src/server`.

## Aturan bisnis penting
1. **Multi-institusi.** Setiap tabel data punya `institution_id`. Pengguna hanya boleh mengakses data
   institusinya sendiri. Nomor tagihan unik **per institusi** (`UNIQUE(institution_id, number)`), boleh sama antar institusi.
2. **UKT lunas sebelum KRS (aturan C1), ditegakkan di SERVER.** Mahasiswa hanya bisa mengambil kelas bila
   tagihan UKT semester berjalan berstatus `paid` dan periode KRS sedang terbuka. Aturan ini didefinisikan
   SATU kali di `checkEnrollmentAccess` (`src/server/enrollment.ts`) dan dipakai oleh `enrollInClass` (penegakan) dan UI (alasan terkunci).
3. **Kuota tidak boleh terlampaui.** Naik-turunnya `classes.enrolled_count` hanya lewat UPDATE atomik bersyarat di
   `enrollInClass`/`dropClass`, dalam transaksi. `CHECK (enrolled_count <= quota)` adalah jaring pengaman.
4. **Webhook.** Signature `X-Signature` = HMAC-SHA256(secret **institusi**, **raw body**), dibandingkan constant-time.
   Idempotensi lewat `webhook_events.event_key`. `paid` bersifat final; `payment.success` menang atas `expired`.
   Setiap notifikasi dicatat di `webhook_events`.
5. **API mitra** read-only, institusi ditentukan oleh API key (bukan parameter), hanya data yang perlu
   (NIM, nama, prodi, angkatan, status UKT, KRS), tanpa email/ID internal.

## Konvensi kode
- Bahasa UI, dokumen, dan pesan galat: Indonesia. Semua yang lain (nama kode, skema DB, nilai status, field JSON, URL/route, komentar, judul test) berbahasa Inggris (`invoice`, `class`, `institution`).
- Fungsi service menerima `ctx: Ctx` sebagai argumen pertama dan memanggil `requireRole(ctx, ...)`.
- Galat yang boleh dilihat pengguna dilempar sebagai `AppError(code, message, status)`; server action
  membungkusnya dengan `safe()` (`src/lib/action.ts`).
- Validasi input dengan Zod di batas sistem (service/route), bukan hanya di form.
- Route handler Next hanya boleh mengekspor `GET`/`POST`/dll; helper taruh di `src/server`.
- Jangan menambah abstraksi atau fitur di luar yang diminta. Perubahan harus kecil dan terfokus.
- Commit kecil dengan pesan bermakna; setiap perubahan aturan bisnis disertai test.

## Hal yang tidak boleh dilakukan AI
- **Jangan mengakses data lintas institusi.** Dilarang query ke tabel bertenant tanpa `eq(<tabel>.institutionId, ctx.institutionId)`.
  `institutionId` HANYA boleh berasal dari `Ctx` (sesi) atau dari API key, **tidak pernah** dari body/query/form/URL.
- **Semua akses data tenant WAJIB lewat `withTenant(institutionId, tx => ...)`** (`src/db/tenant.ts`), bukan `db` langsung.
  Query `db` tanpa konteks tidak akan mengembalikan apa pun (RLS fail-closed); jangan "memperbaikinya" dengan klien admin.
- **Jangan mengimpor `@/db/admin` dari `src/app`, `src/server`, `src/lib`, atau `src/components`** (melewati RLS; ESLint menolaknya).
  Klien itu hanya untuk migrasi, seed, dan test.
- Jangan melonggarkan kebijakan RLS (`drizzle/0001_rls.sql`), memberi `portal_app` hak `BYPASSRLS`/superuser, atau menambah fungsi
  `SECURITY DEFINER` baru tanpa alasan tertulis di DECISIONS.md. Perubahan RLS wajib disertai test di `tests/rls.test.ts`.
- Jangan memindahkan aturan "UKT lunas sebelum KRS" ke UI saja, dan jangan membuat jalur kedua untuk
  menambah peserta kelas selain `enrollInClass`.
- Jangan mengubah `classes.enrolled_count` di luar `enrollInClass`/`dropClass`.
- Jangan menghitung signature dari JSON yang sudah di-parse ulang; selalu dari raw body.
- Jangan menulis secret (HMAC, SESSION_PASSWORD, API key) ke repositori, log, atau jawaban. Jangan membaca atau
  mencetak isi `.env`; hanya `.env.example`.
- Jangan membuat branch, commit, push, atau PR kecuali diminta pemilik repositori.
- Jangan menjalankan test terhadap database selain `*test*`, atau e2e terhadap selain `sevima_e2e` (keduanya memakai `TRUNCATE`).
- Jangan menambah `retries` pada e2e atau membuat spec bergantung pada urutan/akun yang dipakai spec lain.
- Jangan menghapus atau melemahkan test isolasi, kuota, idempotensi, dan syarat lunas agar test "hijau".
- Jangan mengaktifkan kembali Cache Components tanpa membaca DECISIONS.md.
