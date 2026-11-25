# Portal Akademik Terpadu (UKT + KRS)

Aplikasi web fullstack multi-kampus: mahasiswa membayar UKT lewat mock payment gateway, webhook memperbarui
status tagihan, dan KRS hanya terbuka bila UKT semester berjalan **lunas**. Dibuat untuk Tes Teknis
Software Engineer SEVIMA ("Project MT").

**Stack:** Next.js 16 (App Router, TypeScript) · shadcn/ui + Tailwind v4 · PostgreSQL · Drizzle ORM · Zod · iron-session · Vitest.

Dokumen lain: [DECISIONS.md](DECISIONS.md) (keputusan teknis dan prioritas) · [CLAUDE.md](CLAUDE.md) (konteks untuk AI) · [AI_NOTES.md](AI_NOTES.md).

## Menjalankan

### Opsi A: Docker Compose (dianjurkan)

```bash
npm run setup:env          # membuat .env berisi secret acak (butuh Node 20+, tanpa npm install)
docker compose up --build  # db + app; migrasi dan seed berjalan otomatis
```

Buka <http://localhost:3000>.

### Opsi B: lokal (Node 22+, Postgres dari Compose)

```bash
npm install
npm run setup:env
docker compose up -d db    # Postgres di localhost:5432 (database sevima dan sevima_test)
npm run db:migrate         # migrasi + kebijakan RLS + peran portal_app (sebagai pemilik)
npm run db:seed            # idempoten; tambah --reset untuk mengosongkan lalu mengisi ulang
npm run dev
```

> **Sudah punya database dari versi sebelumnya?** Skema kini memakai nama tabel/kolom berbahasa Inggris
> (`students`, `invoices`, `institution_id`, dst.) dan migrasi dibuat ulang dari nol. Reset database lama dengan
> `docker compose down -v` lalu jalankan ulang langkah di atas.

### Secret HMAC

Secret HMAC tiap institusi **tidak ada di repositori**; sesuai ketentuan tes, nilainya dikirim terpisah lewat email.
Nilainya adalah isi `HMAC_SECRET_UCD` dan `HMAC_SECRET_ITBH` di `.env` (dibuat acak oleh `npm run setup:env`).

**Untuk penilai** yang menjalankan aplikasi ini dengan secret dari email: ganti dua baris itu di `.env`

```
HMAC_SECRET_UCD=<secret institusi UCD dari email>
HMAC_SECRET_ITBH=<secret institusi ITBH dari email>
```

lalu jalankan `npm run db:seed` (menyinkronkan secret ke tabel `institutions` tanpa menghapus data lain). Dengan
Docker: ubah `.env` lalu `docker compose up -d --build app`. `npm run setup:env` hanya mengisi nilai yang masih
kosong dan tidak menimpa yang sudah ada, jadi secret dari email tidak akan tertimpa.

## Akun demo

Kata sandi semua akun: `demo12345`. Daftar lengkap juga ada di [`akun-demo.txt`](akun-demo.txt).

| Institusi | Role | Email | Keterangan |
|---|---|---|---|
| UCD | Mahasiswa | `mhs1@ucd.test` | UKT **lunas** (bisa langsung KRS) |
| UCD | Mahasiswa | `mhs2@ucd.test` | UKT belum bayar |
| UCD | Mahasiswa | `mhs3@ucd.test` | UKT kedaluwarsa |
| UCD | Mahasiswa | `mhs4@ucd.test` | UKT belum bayar |
| UCD | Admin Keuangan | `keuangan@ucd.test` | |
| UCD | Admin Akademik | `akademik@ucd.test` | |
| UCD | Operator | `operator@ucd.test` | import mahasiswa + API key mitra |
| ITBH | (sama) | `mhs1..4@itbh.test`, `keuangan@itbh.test`, `akademik@itbh.test`, `operator@itbh.test` | institusi kedua |

Kedua institusi sengaja memakai nomor tagihan dan NIM yang sama (`UKT-2026-0001`, `2026001`, ...) untuk
menunjukkan bahwa keunikan hanya berlaku di dalam satu institusi. Kelas `*105` berkuota 2 dan `*106` berkuota 1
untuk mencoba kuota penuh.

## Alur uji cepat

1. Masuk sebagai `mhs2@ucd.test` → **Tagihan** → *Bayar sekarang* → di halaman mock gateway klik **Bayar**.
2. Kembali ke portal: status **Lunas**, tab **Kelas** kini terbuka. Sebelum bayar, tab itu menampilkan alasan terkunci.
3. Ambil kelas, lihat **KRS saya** (total SKS), batalkan satu kelas.
4. Masuk sebagai `keuangan@ucd.test` → daftar tagihan UCD, filter status. Data ITBH tidak tampil.
5. Masuk sebagai `akademik@ucd.test` → tambah/ubah kelas dan atur periode KRS.

## Bagian yang dikerjakan

| Bagian | Status |
|---|---|
| A1 Tagihan UKT + bayar lewat mock gateway | ✅ |
| A2 Webhook (belum bayar / lunas / kedaluwarsa) | ✅ HMAC per institusi, idempoten, audit |
| A3 Admin keuangan: daftar tagihan + filter status | ✅ |
| B1 Admin akademik: kelas (kuota, hari, jam) + periode KRS | ✅ |
| B2 Mahasiswa: daftar kelas + sisa kuota, ambil/batal, KRS + total SKS | ✅ |
| C1 KRS hanya bila UKT lunas (di server) + alasan terkunci jelas | ✅ |
| Opsional 1: import mahasiswa CSV dengan validasi per baris | ✅ |
| Opsional 2: API mitra read-only dengan API key per mitra | ✅ |

## Mock payment gateway

Ada di dalam aplikasi (`/mock-gateway/pay/<referensi>`), terpisah secara logika dari aplikasi: aplikasi hanya
bergantung pada interface `PaymentGateway` (`src/server/gateway.ts`). Aktif di development, atau bila
`MOCK_GATEWAY_ENABLED=true`.

**Memulai pembayaran:** tombol *Bayar sekarang* membuat charge dan mengarahkan ke halaman mock gateway.

**Memicu webhook** (tiga cara):
- Tombol **Bayar** di halaman mock gateway (`payment.success`); setelah klik Anda langsung dikembalikan ke portal.
  Alat pengujian (**Simulasikan kedaluwarsa**, opsi *event_id tetap*, dan tampilan respons webhook + payload) hanya
  muncul bila `SHOW_TEST_TOOLS=true` (staging dan e2e; mati secara bawaan). Di sana, buka *Opsi pengujian* sebelum klik;
  centang *event_id tetap* lalu klik **Bayar** dua kali untuk melihat respons `duplicate`.
- CLI:
  ```bash
  npm run gateway:send -- --institution UCD --invoice UKT-2026-0002 --event payment.success
  npm run gateway:send -- --institution UCD --invoice UKT-2026-0002 --event payment.success --event-id evt-1   # ulangi => duplikat
  npm run gateway:send -- --institution UCD --invoice UKT-2026-0004 --event payment.success --amount 1000     # anomali
  npm run gateway:send -- --institution UCD --invoice UKT-2026-0003 --bad-signature                         # 401
  ```
- `curl` manual (lihat di bawah).

**Endpoint:** `POST /api/webhooks/gateway`

| Header | Nilai |
|---|---|
| `Content-Type` | `application/json` |
| `X-Signature` | `hex(HMAC-SHA256(secret_institusi, raw_body))`; awalan `sha256=` juga diterima |

**Payload:**

```json
{
  "event_id": "evt_8f3a...",
  "event": "payment.success",
  "institution": "UCD",
  "invoice_number": "UKT-2026-0002",
  "amount": 5000000,
  "occurred_at": "2026-11-24T09:30:00.000Z"
}
```

`event` ∈ {`payment.success`, `payment.expired`}. `amount` dan `occurred_at` opsional; bila `amount` ada
dan berbeda dari tagihan, event dicatat sebagai `anomali` dan status tidak berubah.

```bash
BODY='{"event_id":"evt_1","event":"payment.success","institution":"UCD","invoice_number":"UKT-2026-0002"}'
SIG=$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac "$HMAC_SECRET_UCD" | awk '{print $NF}')
curl -i -X POST http://localhost:3000/api/webhooks/gateway \
  -H 'Content-Type: application/json' -H "X-Signature: $SIG" -d "$BODY"
```

**Respons:**

| HTTP | Arti |
|---|---|
| 200 `{"result":"processed"}` | status tagihan diperbarui |
| 200 `{"result":"duplicate"}` | `event_id` sudah pernah diproses; tidak ada efek |
| 200 `{"result":"ignored"}` | tagihan tak dikenal, event tak dikenal, atau transisi tak berlaku (mis. `expired` setelah `paid`) |
| 200 `{"result":"anomaly"}` | jumlah tidak cocok; status tidak diubah |
| 400 | body bukan JSON / skema tidak sesuai |
| 401 | signature salah **atau** institusi tidak dikenal (sengaja sama) |
| 413 | body > 64 KB |
| 500 | galat internal; aman diulang (idempoten) |

Setiap notifikasi, termasuk yang ditolak, dicatat di tabel `webhook_events` beserta raw body.

## Import mahasiswa (Opsional 1)

Masuk sebagai operator → **Import mahasiswa**. Format CSV (maks. 500 baris, 1 MB), kolom:

```
nim,nama,email,prodi,angkatan,ukt
```

Contoh: [`public/samples/import-students.csv`](public/samples/import-students.csv) (5 baris valid + 6 baris bermasalah:
duplikat dalam file, email salah, nama kosong, angkatan tak masuk akal, UKT bukan angka, NIM sudah ada).
Validasi **per baris**: baris valid masuk (satu transaksi), baris bermasalah dilaporkan dengan nomor baris dan alasan.
Setiap mahasiswa yang masuk langsung mendapat akun dan tagihan UKT semester berjalan. Kata sandi sementara acak
ditampilkan **sekali** untuk diunduh; server hanya menyimpan hash-nya.

## API mitra (Opsional 2)

Operator → **API mitra** → buat key (tampil sekali, bisa dicabut). Read-only, institusi ditentukan oleh key.

```bash
curl -H "Authorization: Bearer mk_..." "http://localhost:3000/api/v1/students?limit=50"
curl -H "Authorization: Bearer mk_..." "http://localhost:3000/api/v1/students/2026001"
```

Header `X-API-Key: mk_...` juga diterima. Paginasi cursor: gunakan `next_cursor` sebagai `?cursor=`.
Respons hanya memuat `studentNumber, name, studyProgram, cohortYear, semester, tuition{number,status}, enrollment{totalCredits,classes[]}`.
Tidak ada email, ID internal, jumlah tagihan, atau data akun.

## Menambah kampus

```bash
npm run campus:add -- --code UNX --name "Universitas X" --domain unx.ac.id
# Docker (image perlu di-build ulang sekali agar skrip ikut): 
docker compose exec app npm run campus:add -- --code UNX --name "Universitas X" --domain unx.ac.id
```

Perintah ini membuat kampus beserta semester berjalan (Ganjil/Genap sesuai tanggal), periode KRS 30 hari, dan tiga akun staf
(`keuangan@`, `akademik@`, `operator@` di domain yang diberikan). **Kata sandi staf dan secret HMAC webhook hanya ditampilkan
sekali** di terminal; yang tersimpan di database hanya hash kata sandinya. `--domain` boleh dilewati (bawaan `<kode>.test`).

- **Kode kampus** (`--code`): 2–16 karakter, huruf besar/angka, diawali huruf. Kode ini dipakai penyedia gateway di field
  `institution` pada webhook. Kode yang sudah ada ditolak, dan data kampus lama tidak disentuh.
- **Secret HMAC:** bila env `HMAC_SECRET_<KODE>` sudah diisi (mis. secret yang dikirim lewat email), nilainya dipakai; jika tidak,
  secret acak dibuat. Webhook asli hanya butuh secret itu tersimpan di database. Untuk memakai **mock gateway/CLI** pada kampus
  baru, tambahkan juga `HMAC_SECRET_<KODE>` ke `.env` dan ke `environment:` di `docker-compose.yml`.
- **Mahasiswa dan kelas** tidak dibuat di sini: operator kampus mengimpor CSV, admin akademik membuat kelas.
- Belum ada fitur ganti kata sandi; catat kata sandi awal yang ditampilkan.

## Row-Level Security

Isolasi antar-institusi ditegakkan di tiga lapis: filter dari `Ctx` di kode, FK komposit, dan **RLS Postgres**.
- Aplikasi memakai `DATABASE_URL` = peran `portal_app` (bukan superuser, tanpa `BYPASSRLS`). Migrasi dan seed memakai
  `DATABASE_ADMIN_URL` (pemilik). `npm run setup:env` mengisi keduanya dan meng-upgrade `.env` lama.
- Semua akses data tenant lewat `withTenant(institutionId, tx => ...)` (`src/db/tenant.ts`), yang mengatur
  `app.institution_id` per transaksi. Tanpa konteks, tidak ada baris yang terlihat (fail-closed).
- Bila `DATABASE_URL` memakai superuser/`BYPASSRLS`, aplikasi menolak jalan dengan pesan yang jelas.
- Rincian dan batasannya (mis. RLS tidak menahan SQL injection) ada di [DECISIONS.md](DECISIONS.md) keputusan 3.

## Test

```bash
npm test          # Vitest melawan Postgres sungguhan (TEST_DATABASE_URL, harus bernama *test*)
```

106 test, mencakup:
- **Syarat lunas sebelum KRS** (`tests/enrollment-paid.test.ts`): belum bayar / kedaluwarsa / tanpa tagihan ditolak di server,
  alur bayar → buka, webhook palsu tidak membuka KRS, periode tutup.
- **Kuota** (`tests/quota.test.ts`): 25 mahasiswa berebut 5 kursi paralel → tepat 5; klik ganda; rollback; CHECK constraint.
- **Idempotensi webhook** (`tests/webhook.test.ts`): duplikat, 10 pengiriman paralel, event tak berurutan,
  signature (secret institusi lain, raw body, `sha256=`), event palsu tak bisa memblokir `event_id` sah, audit lengkap.
- **Isolasi antar-institusi** (`tests/tenant.test.ts`, `tests/apikeys.test.ts`): level service, FK komposit database, API mitra.
- **Row-Level Security** (`tests/rls.test.ts`): aplikasi berjalan sebagai `portal_app`; tanpa konteks semua tabel kosong; `SELECT`/`UPDATE`/`DELETE`
  tanpa `WHERE` hanya menyentuh tenant sendiri; menulis ke tenant lain ditolak; konteks tidak bocor antar koneksi pool;
  peran aplikasi tidak bisa mematikan RLS.
- **Import** (`tests/import.test.ts`): validasi per baris, duplikat, BOM/alias header, batas baris, dan penolakan format selain CSV.
- **Mock gateway** (`tests/gateway.test.ts`): referensi pembayaran bertanda tangan; referensi palsu atau yang diubah ditolak.

Test aturan inti diuji juga dengan *mutation check*: mematikan aturan lunas, guard kuota, atau idempotensi
membuat test yang relevan gagal.

```bash
npx tsc --noEmit   # tipe
npm run lint
```

### Test end-to-end (Playwright)

Menjalankan aplikasi sungguhan di browser Chromium, termasuk emulasi **ponsel** (Pixel 7).

```bash
docker compose up -d db           # Postgres (pemilik: postgres)
npx playwright install chromium   # sekali saja (±125 MB ke ~/.cache/ms-playwright)
npm run e2e                       # build produksi + server di :3100 + database khusus `sevima_e2e`
npm run e2e:ui                    # mode interaktif (opsional)
```

`e2e/global-setup.ts` membuat database `sevima_e2e`, menjalankan migrasi (termasuk RLS), dan `seed --reset`, sehingga tidak pernah
menyentuh database development. Build ke folder `.next-e2e` agar tidak bentrok dengan `npm run dev`. Laporan HTML ada di
`playwright-report/`, dan trace/screenshot kegagalan di `test-results/`.

| Spec | Yang dibuktikan di browser |
|---|---|
| `pay-enrollment.spec.ts` (desktop **dan** ponsel) | belum bayar → KRS terkunci beserta alasannya → bayar di mock gateway → webhook → KRS terbuka → ambil kelas → KRS + total SKS → batal; tanpa scroll horizontal |
| `quota-full.spec.ts` | dua pengguna berebut kursi terakhir: halaman basi yang menekan "Ambil" ditolak server ("Kuota kelas sudah penuh.") |
| `late-payment.spec.ts` | tagihan kedaluwarsa dibayar ulang; webhook ganda = `duplicate`; event kedaluwarsa setelah lunas = `ignored` |
| `role-isolation.spec.ts` | keuangan UCD vs ITBH saling tidak melihat data; API mitra per institusi; akses per role; login gagal |
| `import-csv.spec.ts` | impor CSV contoh (5 berhasil, 6 gagal), lalu mahasiswa hasil impor login dengan kata sandi sementara dan KRS-nya terkunci |

Spec berjalan berurutan tanpa retry (state database dibagi, mis. kuota), dan tiap spec memakai akun seed yang berbeda agar tidak saling mengganggu.

## Asumsi

- Satu mahasiswa punya satu tagihan UKT per semester; hanya satu semester yang "berjalan" per institusi.
- Format payload webhook mengikuti bagian *Mock payment gateway* di atas; bila dokumentasi gateway resmi berbeda,
  yang perlu disesuaikan hanya `payloadSchema` di `src/server/webhook.ts`.
- Input tanggal periode KRS dianggap WIB (UTC+7).
- "Operator kampus" menangani import dan API key mitra.
- Tagihan `expired` boleh dibayar ulang; bila pembayaran masuk, status menjadi `paid`.
- Bentrok jadwal antar kelas tidak diperiksa (tidak diminta soal).

## Batasan yang diketahui

Belum ada: rate limiting (login dan API mitra), ganti kata sandi, dan enkripsi kolom secret HMAC. Lihat DECISIONS.md untuk alasannya.

`npm audit` masih melaporkan temuan tingkat moderate, seluruhnya pada tooling: CLI `shadcn` (hanya
`shadcn/tailwind.css` yang dipakai saat build; `minimatch` lewat `ts-morph`) dan `esbuild` lama di dalam
`drizzle-kit` (devDependency). Tidak ada yang dimuat oleh kode aplikasi saat berjalan.
