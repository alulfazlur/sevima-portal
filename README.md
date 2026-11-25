# Portal Akademik Terpadu (UKT + KRS)

Platform web multi-kampus yang menyatukan **pembayaran UKT** dan **pengisian KRS**. Mahasiswa membayar Uang Kuliah Tunggal
lewat payment gateway, notifikasi pembayaran (webhook) memperbarui status tagihan secara otomatis, dan Kartu Rencana Studi
hanya terbuka bila UKT semester berjalan **lunas**. Banyak kampus berbagi satu database dengan isolasi data yang ditegakkan
di tiga lapis, termasuk oleh PostgreSQL sendiri.

> Project MT untuk Tes Teknis Software Engineer SEVIMA.

## Daftar isi

- [Fitur](#fitur)
- [Tech stack](#tech-stack)
- [Arsitektur](#arsitektur)
- [Memulai](#memulai)
- [Konfigurasi](#konfigurasi)
- [Akun demo dan alur uji cepat](#akun-demo-dan-alur-uji-cepat)
- [Mock payment gateway dan webhook](#mock-payment-gateway-dan-webhook)
- [Import mahasiswa (CSV)](#import-mahasiswa-csv)
- [API mitra](#api-mitra)
- [Menambah kampus](#menambah-kampus)
- [Keamanan dan isolasi data](#keamanan-dan-isolasi-data)
- [Test dan kualitas kode](#test-dan-kualitas-kode)
- [Lingkungan dan deployment](#lingkungan-dan-deployment)
- [Cakupan, asumsi, dan batasan](#cakupan-asumsi-dan-batasan)
- [Pemecahan masalah](#pemecahan-masalah)
- [Dokumentasi lain](#dokumentasi-lain)

## Fitur

| Peran | Kemampuan |
|---|---|
| **Mahasiswa** | Melihat tagihan UKT semester berjalan dan membayar; melihat kelas beserta sisa kuota; mengambil dan membatalkan kelas; melihat KRS dan total SKS. Nyaman dipakai di ponsel. |
| **Admin keuangan** | Daftar tagihan kampusnya dengan filter status, pencarian (nama, NIM, nomor tagihan), dan ringkasan jumlah per status. |
| **Admin akademik** | Mengelola kelas (kode, SKS, kuota, hari, jam) dan periode KRS per semester. |
| **Operator kampus** | Mengimpor mahasiswa dari CSV dengan validasi per baris; menerbitkan dan mencabut API key mitra. |
| **Mitra (sistem lain)** | API read-only untuk membaca data mahasiswa beserta status UKT dan KRS, dengan API key per mitra. |

Aturan inti yang ditegakkan **di server**:

- **UKT lunas sebelum KRS.** Mahasiswa hanya dapat mengambil kelas bila UKT semester berjalan berstatus `paid` dan periode KRS
  sedang terbuka. Bila terkunci, halaman menampilkan alasan yang jelas.
- **Kuota tidak pernah terlampaui**, bahkan saat banyak mahasiswa mengambil kelas yang sama secara bersamaan.
- **Webhook pembayaran** diverifikasi dengan HMAC-SHA256 per kampus, idempoten, tahan terhadap event tak berurutan, dan seluruh
  notifikasi (termasuk yang ditolak) tercatat untuk audit.
- **Data satu kampus tidak pernah terlihat oleh kampus lain.**

## Tech stack

| Lapisan | Teknologi |
|---|---|
| Framework | Next.js 16 (App Router, Server Components, Server Actions), React 19, TypeScript |
| UI | Tailwind CSS v4, shadcn/ui (Base UI), Lucide, Sonner |
| Database | PostgreSQL 17, Drizzle ORM, migrasi SQL (drizzle-kit) |
| Validasi dan auth | Zod, iron-session (cookie terenkripsi), bcryptjs |
| Test | Vitest (melawan PostgreSQL sungguhan), Playwright (desktop dan ponsel) |
| Pengemasan | Docker, Docker Compose |

## Arsitektur

```
   Browser ──► src/app  (halaman, Server Action, Route Handler)
                  │  requireUser(role) → Ctx { institutionId, userId, role }
                  ▼
              src/server  (SELURUH aturan bisnis; TypeScript murni tanpa Next/React)
                  │  withTenant(institutionId, tx => …)
                  ▼
              src/db  ──► PostgreSQL (peran `portal_app`, Row-Level Security)

   Gateway pembayaran ──► POST /api/webhooks/gateway ──► src/server/webhook.ts
   Mitra              ──► GET  /api/v1/students      ──► src/server/apikeys.ts
```

- **Logika bisnis terpisah dari framework.** Semua aturan ada di `src/server`; halaman dan route handler hanya memanggilnya.
  Setiap fungsi layanan menerima `ctx` sebagai argumen pertama.
- **Isolasi kampus berlapis tiga:** (1) kode: `institutionId` hanya berasal dari sesi atau API key, tidak pernah dari input;
  (2) skema: foreign key komposit `(institution_id, id)`; (3) **Row-Level Security** PostgreSQL yang *fail-closed*.
- **Dua koneksi database:** pemilik (`DATABASE_ADMIN_URL`) hanya untuk migrasi, seed, dan test; aplikasi berjalan sebagai peran
  terbatas `portal_app` (`DATABASE_URL`) yang tunduk pada RLS. Aturan ESLint melarang kode aplikasi memakai klien pemilik.
- **Payment gateway di balik antarmuka** `PaymentGateway` (`src/server/gateway.ts`): mengganti mock dengan gateway sungguhan
  hanya mengubah satu berkas.

```
src/app/        halaman, layout, Server Action, route handler
src/components/ komponen UI bersama (shadcn di ui/)
src/lib/        sesi, autentikasi, format, flag fitur
src/server/     logika bisnis: webhook, enrollment, invoices, academic, apikeys, import, gateway
src/db/         skema Drizzle, koneksi, withTenant, seed, campus:add
drizzle/        migrasi SQL (0000 skema, 0001 Row-Level Security)
tests/          Vitest · e2e/  Playwright · scripts/  CLI pendukung
```

## Memulai

### Prasyarat

- Docker dan Docker Compose
- Node.js 20+ untuk `npm run setup:env` (Node 22+ bila menjalankan aplikasi di luar Docker)

### Jalur cepat (Docker Compose)

```bash
npm run setup:env          # membuat .env berisi secret acak (tanpa npm install)
docker compose up --build  # database + aplikasi; migrasi dan seed berjalan otomatis
```

Buka <http://localhost:3000> dan masuk dengan [akun demo](#akun-demo-dan-alur-uji-cepat).

Menghentikan: `Ctrl+C`. Menjalankan lagi tanpa build ulang: `docker compose up` (atau `up -d` di latar belakang).

### Pengembangan lokal

```bash
npm install
npm run setup:env
docker compose up -d db    # PostgreSQL di localhost:5432 (database sevima dan sevima_test)
npm run db:migrate         # migrasi + kebijakan RLS + peran portal_app
npm run db:seed            # data demo (idempoten)
npm run dev                # http://localhost:3000
```

### Perintah npm

| Perintah | Fungsi |
|---|---|
| `npm run dev` · `build` · `start` | Server pengembangan, build produksi, menjalankan hasil build |
| `npm run setup:env` | Membuat atau melengkapi `.env` dengan secret acak; tidak menimpa nilai yang sudah ada dan tidak mencetak secret |
| `npm run db:generate` | Membuat migrasi SQL dari perubahan `src/db/schema.ts` |
| `npm run db:migrate` | Menjalankan migrasi sebagai pemilik, lalu mengaktifkan login peran aplikasi |
| `npm run db:seed` | Mengisi data demo dua kampus; `-- --reset` mengosongkan semua tabel lebih dulu |
| `npm run campus:add` | Menambah kampus baru ([lihat bagian ini](#menambah-kampus)) |
| `npm run gateway:send` | Mengirim webhook bertanda tangan seperti gateway ([lihat bagian ini](#mock-payment-gateway-dan-webhook)) |
| `npm test` · `npm run e2e` | Test unit/integrasi dan test end-to-end |
| `npm run lint` | ESLint (termasuk larangan memakai klien database pemilik di kode aplikasi) |

## Konfigurasi

Semua konfigurasi lewat variabel lingkungan. `npm run setup:env` membuat `.env` dari `.env.example` dengan nilai acak untuk semua
secret. **Jangan commit `.env`.**

| Variabel | Wajib | Keterangan |
|---|---|---|
| `DATABASE_ADMIN_URL` | ya | Koneksi pemilik database: hanya untuk migrasi, seed, dan test (melewati RLS) |
| `DATABASE_URL` | ya | Koneksi aplikasi sebagai peran `portal_app` (tunduk RLS). Aplikasi menolak berjalan bila ini superuser/`BYPASSRLS` |
| `APP_DB_PASSWORD` | ya | Kata sandi peran `portal_app`, diaktifkan oleh `db:migrate` |
| `SESSION_PASSWORD` | ya | Kunci enkripsi sesi, minimal 32 karakter acak |
| `APP_URL` | ya | URL publik aplikasi (dipakai mock gateway memanggil webhook) |
| `HMAC_SECRET_<KODE>` | ya | Secret webhook per kampus, mis. `HMAC_SECRET_UCD`, `HMAC_SECRET_ITBH` |
| `TEST_DATABASE_URL` | test | Database terpisah untuk `npm test`; namanya harus mengandung `test` |
| `COOKIE_SECURE` | produksi | `true` bila aplikasi dilayani lewat HTTPS |
| `MOCK_GATEWAY_ENABLED` | opsional | Halaman mock payment gateway. Bawaan: aktif di luar produksi |
| `SHOW_TEST_TOOLS` | opsional | Alat uji di halaman mock gateway. Bawaan: **mati**; hanya untuk staging dan e2e |

### Secret HMAC

Secret HMAC tiap kampus **tidak ada di repositori**; nilainya dikirim terpisah lewat email. Nilai bawaan
dari `setup:env` adalah secret acak.

Untuk menjalankan dengan secret dari email: ganti dua baris di `.env`

```
HMAC_SECRET_UCD=<secret institusi UCD dari email>
HMAC_SECRET_ITBH=<secret institusi ITBH dari email>
```

lalu jalankan `npm run db:seed` (menyinkronkan secret ke tabel `institutions` tanpa menghapus data lain). Dengan Docker:
`docker compose up -d --build app`. `setup:env` hanya mengisi nilai yang masih kosong, jadi secret yang sudah Anda isi tidak tertimpa.

## Akun demo dan alur uji cepat

Kata sandi semua akun: `demo12345` (daftar lengkap: [`akun-demo.txt`](akun-demo.txt)).

| Kampus | Peran | Email | Keterangan |
|---|---|---|---|
| UCD | Mahasiswa | `mhs1@ucd.test` | UKT **lunas**, bisa langsung mengisi KRS |
| UCD | Mahasiswa | `mhs2@ucd.test` | UKT belum bayar |
| UCD | Mahasiswa | `mhs3@ucd.test` | UKT kedaluwarsa |
| UCD | Mahasiswa | `mhs4@ucd.test` | UKT belum bayar |
| UCD | Admin keuangan | `keuangan@ucd.test` | |
| UCD | Admin akademik | `akademik@ucd.test` | |
| UCD | Operator | `operator@ucd.test` | Import mahasiswa dan API key mitra |
| ITBH | (sama) | `mhs1..4@itbh.test`, `keuangan@itbh.test`, `akademik@itbh.test`, `operator@itbh.test` | Kampus kedua |

Kedua kampus sengaja memakai NIM dan nomor tagihan yang sama (`2026001`, `UKT-2026-0001`, …) untuk menunjukkan bahwa keunikan hanya
berlaku di dalam satu kampus. Kelas berkode `*105` berkuota 2 dan `*106` berkuota 1, untuk mencoba kuota penuh.

**Alur uji cepat**

1. Masuk sebagai `mhs2@ucd.test` → **Kelas**: KRS terkunci beserta alasannya.
2. **Tagihan** → *Bayar sekarang* → klik **Bayar** di halaman mock gateway. Anda kembali ke portal dengan status **Lunas**.
3. **Kelas** kini terbuka: ambil kelas, lihat **KRS saya** (total SKS), batalkan satu kelas.
4. Masuk sebagai `keuangan@ucd.test`: daftar tagihan UCD dengan filter status. Data ITBH tidak tampil.
5. Masuk sebagai `akademik@ucd.test`: tambah atau ubah kelas dan atur periode KRS.

## Mock payment gateway dan webhook

Mock gateway ada di dalam aplikasi (`/mock-gateway/pay/<referensi>`) dan hanya bergantung pada antarmuka `PaymentGateway`.
Referensi pembayarannya **bertanda tangan** (HMAC dengan kunci turunan `SESSION_PASSWORD`), sehingga tidak bisa dipalsukan.

### Memicu webhook

- **Dari UI:** klik **Bayar** di halaman mock gateway (event `payment.success`). Di lingkungan dengan `SHOW_TEST_TOOLS=true` tersedia
  juga bagian *Opsi pengujian*: tombol **Simulasikan kedaluwarsa** (`payment.expired`), opsi `event_id` tetap untuk menguji
  idempotensi, serta tampilan respons webhook dan payload yang dikirim.
- **Dari CLI:**
  ```bash
  npm run gateway:send -- --institution UCD --invoice UKT-2026-0002 --event payment.success
  npm run gateway:send -- --institution UCD --invoice UKT-2026-0002 --event payment.success --event-id evt-1   # kirim ulang: duplicate
  npm run gateway:send -- --institution UCD --invoice UKT-2026-0004 --event payment.success --amount 1000     # jumlah beda: anomaly
  npm run gateway:send -- --institution UCD --invoice UKT-2026-0003 --bad-signature                         # signature salah: 401
  ```
  Di Docker: `docker compose exec app npm run gateway:send -- …`. Hanya `--institution` dan `--invoice` yang wajib
  (`--event` bawaannya `payment.success`).
- **Dari curl** (contoh di bawah).

### Endpoint

`POST /api/webhooks/gateway`

| Header | Nilai |
|---|---|
| `Content-Type` | `application/json` |
| `X-Signature` | `hex(HMAC-SHA256(secret_kampus, raw_body))`; awalan `sha256=` juga diterima |

Signature dihitung dari **body mentah** persis seperti dikirim, bukan dari JSON hasil parse ulang.

**Payload**

```json
{
  "event_id": "evt_8f3a2c",
  "event": "payment.success",
  "institution": "UCD",
  "invoice_number": "UKT-2026-0002",
  "amount": 5000000,
  "occurred_at": "2026-11-24T09:30:00.000Z"
}
```

| Field | Tipe | Keterangan |
|---|---|---|
| `event_id` | string (1–128) | Pengenal unik event; dasar idempotensi |
| `event` | string | `payment.success` atau `payment.expired` |
| `institution` | string (1–32) | Kode kampus |
| `invoice_number` | string (1–64) | Nomor tagihan (unik per kampus) |
| `amount` | integer > 0, opsional | Bila ada dan berbeda dari tagihan, event dicatat sebagai `anomaly` dan status tidak berubah |
| `occurred_at` | string, opsional | Waktu kejadian menurut gateway |

```bash
SECRET=$(grep '^HMAC_SECRET_UCD=' .env | cut -d= -f2-)
BODY='{"event_id":"evt_1","event":"payment.success","institution":"UCD","invoice_number":"UKT-2026-0002"}'
SIG=$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac "$SECRET" | awk '{print $NF}')
curl -i -X POST http://localhost:3000/api/webhooks/gateway \
  -H 'Content-Type: application/json' -H "X-Signature: $SIG" -d "$BODY"
```

**Respons**

| HTTP | Isi | Arti |
|---|---|---|
| 200 | `{"ok":true,"result":"processed"}` | Status tagihan diperbarui |
| 200 | `{"ok":true,"result":"duplicate"}` | `event_id` sudah pernah diproses; tidak ada efek |
| 200 | `{"ok":true,"result":"ignored"}` | Tagihan atau jenis event tak dikenal, atau transisi tidak berlaku (mis. `expired` setelah `paid`) |
| 200 | `{"ok":true,"result":"anomaly"}` | Jumlah tidak cocok; status tidak diubah |
| 400 | `invalid_json` / `invalid_payload` | Body bukan JSON atau tidak sesuai skema |
| 401 | `invalid_signature` | Signature salah **atau** kampus tidak dikenal (sengaja sama agar kode kampus tidak bisa ditebak) |
| 413 | `payload_too_large` | Body lebih dari 64 KB |
| 500 | `internal_error` | Galat internal; aman diulang karena idempoten |

**Aturan status tagihan**

| Status sekarang | `payment.success` | `payment.expired` |
|---|---|---|
| `unpaid` | → `paid` | → `expired` |
| `expired` | → `paid` (pembayaran terlambat tetap diakui) | diabaikan |
| `paid` | diabaikan | diabaikan (`paid` bersifat final) |

Setiap notifikasi, termasuk yang ditolak atau bukan JSON, dicatat di tabel `webhook_events` beserta raw body untuk audit.

## Import mahasiswa (CSV)

Masuk sebagai operator → **Import mahasiswa**. Format CSV, maksimal 500 baris dan 1 MB, dengan kolom:

```
nim,nama,email,prodi,angkatan,ukt
```

Header berbahasa Indonesia atau Inggris diterima (mis. `student_number`, `name`, `study_program`, `cohort_year`, `tuition`).
Contoh file: [`public/samples/import-students.csv`](public/samples/import-students.csv) berisi 5 baris valid dan 6 baris bermasalah
(duplikat dalam file, email salah, nama kosong, angkatan tidak masuk akal, UKT bukan angka, NIM sudah terdaftar).

- Validasi **per baris**: baris valid masuk dalam satu transaksi, baris bermasalah dilaporkan beserta nomor baris dan alasannya.
- Setiap mahasiswa yang masuk langsung mendapat akun dan tagihan UKT semester berjalan, sehingga langsung mengikuti alur KRS.
- Kata sandi sementara dibuat acak dan ditampilkan **sekali** untuk diunduh; server hanya menyimpan hash-nya.
- Format selain `.csv` ditolak.

## API mitra

API read-only untuk mitra. **Kampus ditentukan oleh API key**, bukan oleh parameter, sehingga sebuah key hanya dapat membaca data
kampus yang menerbitkannya. Operator membuat key di **API mitra** (tampil sekali, dapat dicabut kapan saja).

**Autentikasi:** `Authorization: Bearer mk_…` atau header `X-API-Key: mk_…`.

| Endpoint | Fungsi |
|---|---|
| `GET /api/v1/students?limit=50&cursor=<NIM>` | Daftar mahasiswa, berurut NIM, paginasi kursor (`limit` 1–100) |
| `GET /api/v1/students/{NIM}` | Satu mahasiswa |

```bash
curl -H "Authorization: Bearer $API_KEY" "http://localhost:3000/api/v1/students?limit=2"
```

```json
{
  "data": [
    {
      "studentNumber": "2026001",
      "name": "Aulia Rahma",
      "studyProgram": "Informatika",
      "cohortYear": 2026,
      "semester": "Ganjil 2026/2027",
      "tuition": { "number": "UKT-2026-0001", "status": "paid" },
      "enrollment": { "totalCredits": 3, "classes": [ { "code": "IF101", "courseName": "Algoritma dan Pemrograman", "credits": 3 } ] }
    }
  ],
  "next_cursor": "2026002"
}
```

Gunakan `next_cursor` sebagai `?cursor=` pada permintaan berikutnya; nilainya `null` pada halaman terakhir.
`tuition` bernilai `null` bila mahasiswa belum punya tagihan.

| HTTP | Arti |
|---|---|
| 200 | Berhasil |
| 400 `invalid_query` | Parameter tidak valid (mis. `limit` di luar 1–100) |
| 401 `unauthorized` | Key tidak ada, tidak valid, atau sudah dicabut |
| 404 `not_found` | Mahasiswa tidak ada di kampus pemilik key |
| 405 | Metode selain `GET` |

**Minimisasi data:** respons tidak memuat email, ID internal, nominal tagihan, maupun data akun. Semua respons memakai
`Cache-Control: no-store`.

## Menambah kampus

```bash
npm run campus:add -- --code UNX --name "Universitas X" --domain unx.ac.id
# Docker:
docker compose exec app npm run campus:add -- --code UNX --name "Universitas X" --domain unx.ac.id
```

Perintah ini membuat kampus beserta semester berjalan (Ganjil atau Genap menurut tanggal), periode KRS 30 hari, dan tiga akun staf
(`keuangan@`, `akademik@`, `operator@` pada domain yang diberikan). **Kata sandi staf dan secret HMAC hanya ditampilkan sekali** di
terminal; database hanya menyimpan hash kata sandi. `--domain` boleh dilewati (bawaan `<kode>.test`).

- **Kode kampus** (`--code`): 2–16 karakter, huruf besar atau angka, diawali huruf. Kode ini dipakai gateway pada field `institution`.
  Kode yang sudah ada ditolak dan data kampus lama tidak disentuh.
- **Secret HMAC:** bila `HMAC_SECRET_<KODE>` sudah diisi di lingkungan, nilainya dipakai; jika tidak, secret acak dibuat.
  Untuk memakai mock gateway atau CLI pada kampus baru, tambahkan juga variabel itu ke `.env` dan ke `environment:` pada
  `docker-compose.yml`.
- **Mahasiswa dan kelas** tidak dibuat di sini: operator mengimpor CSV, admin akademik membuat kelas.

## Keamanan dan isolasi data

| Area | Pengamanan |
|---|---|
| Isolasi kampus | Filter dari `Ctx` di kode, foreign key komposit, dan Row-Level Security PostgreSQL yang *fail-closed* (tanpa konteks, tidak ada baris yang terlihat). Aplikasi menolak berjalan bila terhubung sebagai superuser/`BYPASSRLS` |
| Webhook | HMAC-SHA256 dari body mentah, perbandingan *constant-time*, idempotensi lewat kunci unik, kunci baris `FOR UPDATE`, semua notifikasi dicatat |
| Autentikasi | Cookie sesi terenkripsi (`httpOnly`, `sameSite=lax`, kedaluwarsa 8 jam); kata sandi di-hash bcrypt; respons login seragam agar email tidak bisa ditebak |
| API key | Acak 256-bit; hanya hash SHA-256 dan prefiks yang disimpan; tampil sekali; dapat dicabut |
| Validasi | Zod di batas sistem (service dan route), bukan hanya di formulir |
| Kuota | `UPDATE … WHERE enrolled_count < quota` atomik, dengan `CHECK` database sebagai jaring pengaman terakhir |
| Secret | Tidak pernah ditulis di repositori; `.env` di-ignore |

Rincian keputusan dan trade-off ada di [DECISIONS.md](DECISIONS.md).

## Test dan kualitas kode

```bash
npm test           # 115 test Vitest melawan PostgreSQL sungguhan (TEST_DATABASE_URL, namanya harus mengandung "test")
npm run e2e        # 10 skenario Playwright (desktop dan ponsel Pixel 7)
npx tsc --noEmit   # pemeriksaan tipe
npm run lint
```

**Test unit dan integrasi** (`tests/`)

- **Syarat lunas sebelum KRS:** belum bayar, kedaluwarsa, atau tanpa tagihan ditolak di server; webhook palsu tidak membuka KRS; periode tutup.
- **Kuota:** 25 mahasiswa berebut 5 kursi secara paralel menghasilkan tepat 5; klik ganda; rollback; `CHECK` database.
- **Webhook:** idempotensi (termasuk 10 pengiriman paralel), event tak berurutan, signature dari raw body, event palsu tidak dapat memblokir `event_id` yang sah, audit lengkap.
- **Isolasi:** antar-kampus di level service, foreign key komposit, API mitra, dan RLS (peran aplikasi tidak dapat mematikan RLS, konteks tidak bocor antar koneksi).
- **Import, mock gateway, dan penambahan kampus.**

Aturan inti juga diuji dengan *mutation check*: mematikan syarat lunas, guard kuota, atau idempotensi membuat test yang relevan gagal.

**Test end-to-end** menjalankan aplikasi sungguhan di Chromium pada database khusus `sevima_e2e` (dibuat dan di-seed otomatis, tidak pernah
menyentuh database development):

```bash
docker compose up -d db
npx playwright install chromium   # sekali saja
npm run e2e
```

Skenario: alur bayar → KRS (desktop dan ponsel), perebutan kursi terakhir dengan halaman basi, pembayaran terlambat, isolasi antar-kampus
dan akses per peran, serta import CSV. Spec berjalan berurutan tanpa retry karena berbagi state database.

## Lingkungan dan deployment

| Lingkungan | Branch | Perilaku |
|---|---|---|
| Produksi / develop | `develop` | Halaman mock gateway hanya berisi tombol **Bayar**; alat uji mati (`SHOW_TEST_TOOLS` tidak diset) |
| Staging | `staging` | Kode sama dengan `develop`; alat uji menyala secara bawaan di `docker-compose.yml` |

**Daftar periksa sebelum produksi**

- [ ] Ganti semua secret (`SESSION_PASSWORD`, `APP_DB_PASSWORD`, `HMAC_SECRET_*`) dengan nilai acak yang panjang dan simpan di pengelola secret.
- [ ] Layani aplikasi lewat HTTPS dan set `COOKIE_SECURE=true`.
- [ ] Ganti mock gateway dengan gateway sungguhan melalui antarmuka `PaymentGateway`, lalu set `MOCK_GATEWAY_ENABLED=false`.
- [ ] Pastikan `DATABASE_URL` memakai peran `portal_app` dan database tidak dapat diakses publik.
- [ ] Jangan menjalankan data demo: `Dockerfile` bawaan menjalankan `db:migrate && db:seed` saat start agar mudah dinilai. Untuk produksi, ganti
  perintah start menjadi `npm run db:migrate && npm run start` dan buat kampus lewat `campus:add`.
- [ ] Atur cadangan database dan uji pemulihannya; tambahkan rate limiting di lapisan proxy (belum ada di aplikasi).

## Cakupan, asumsi, dan batasan

| Bagian | Status |
|---|---|
| A1 Tagihan UKT dan pembayaran lewat mock gateway | ✅ |
| A2 Webhook (belum bayar, lunas, kedaluwarsa) | ✅ HMAC per kampus, idempoten, audit |
| A3 Admin keuangan: daftar tagihan dengan filter status | ✅ |
| B1 Admin akademik: kelas (kuota, hari, jam) dan periode KRS | ✅ |
| B2 Mahasiswa: daftar kelas dan sisa kuota, ambil/batal, KRS dan total SKS | ✅ |
| C1 KRS hanya bila UKT lunas (di server), dengan alasan terkunci yang jelas | ✅ |
| Opsional 1: import mahasiswa CSV dengan validasi per baris | ✅ |
| Opsional 2: API mitra read-only dengan API key per mitra | ✅ |

**Asumsi**

- Satu mahasiswa punya satu tagihan UKT per semester, dan hanya satu semester yang "berjalan" per kampus.
- Format payload webhook mengikuti bagian [Mock payment gateway](#mock-payment-gateway-dan-webhook); bila gateway sungguhan berbeda,
  yang perlu disesuaikan hanya `payloadSchema` di `src/server/webhook.ts`.
- Input tanggal periode KRS dianggap WIB (UTC+7).
- Operator kampus menangani import mahasiswa dan API key mitra.
- Tagihan `expired` boleh dibayar ulang; bila pembayaran masuk, statusnya menjadi `paid`.
- Import hanya mendukung CSV (Excel dikecualikan demi menghindari risiko pemrosesan arsip dan dependensi tambahan).

**Batasan yang diketahui**

- Belum ada rate limiting (login dan API mitra), ganti kata sandi, dan enkripsi kolom secret HMAC. Alasannya ada di
  [DECISIONS.md](DECISIONS.md).
- Bentrok jadwal antar-kelas tidak diperiksa, dan di luar cakupan: waitlist, prasyarat mata kuliah, cicilan, rekonsiliasi pembayaran,
  serta integrasi payment gateway sungguhan.
- Log aplikasi masih sederhana (belum terstruktur dan belum ada metrik).
- `npm audit` melaporkan temuan tingkat *moderate* yang seluruhnya berada pada tooling (CLI `shadcn` dan `esbuild` lama di dalam
  `drizzle-kit`); tidak ada yang dimuat oleh kode aplikasi saat berjalan.

## Pemecahan masalah

| Gejala | Penyebab dan solusi |
|---|---|
| `port is already allocated` / `address already in use` | Port 3000 atau 5432 dipakai proses lain. Hentikan prosesnya atau jalankan `docker compose down` |
| `failed to connect to the docker API` | Daemon Docker belum berjalan. Di Linux/WSL: `sudo systemctl enable --now docker` |
| `APP_DB_PASSWORD belum diatur` / `SESSION_PASSWORD harus diatur` | `.env` belum dibuat. Jalankan `npm run setup:env` |
| `DATABASE_URL memakai peran … yang melewati Row-Level Security` | `DATABASE_URL` mengarah ke superuser. Jalankan `npm run setup:env`, lalu `npm run db:migrate` |
| Webhook menjawab `401` padahal tanda tangan benar | Secret di `.env` berbeda dengan yang tersimpan di database. Samakan, lalu `npm run db:seed` (Docker: `docker compose up -d --build app`) |
| Ingin mengembalikan data demo ke kondisi awal | `npm run db:seed -- --reset` (Docker: `docker compose exec app npm run db:seed -- --reset`). Perintah ini mengosongkan semua tabel |
| `npm test` menolak berjalan | Test memakai `TRUNCATE`, jadi hanya mau berjalan pada database yang namanya mengandung `test`. Periksa `TEST_DATABASE_URL` |

## Dokumentasi lain

- [DECISIONS.md](DECISIONS.md): keputusan teknis, alternatif, dan prioritas pengerjaan
- [CLAUDE.md](CLAUDE.md): konteks, aturan bisnis, dan batasan untuk asisten AI
- [AI_NOTES.md](AI_NOTES.md): refleksi bekerja bersama AI
- [akun-demo.txt](akun-demo.txt): daftar akun demo
