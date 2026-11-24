# DECISIONS

Tiga keputusan teknis terpenting, lalu prioritas dalam 48 jam dan keputusan kecil lain.

---

## 1. Webhook: idempotensi, urutan event, dan audit

**Konteks**
Sistem pembayaran nyata tidak ideal: notifikasi bisa terkirim dua kali (retry), datang tidak berurutan
(`payment.expired` sampai setelah `payment.success`), datang paralel, atau dipalsukan. Soal meminta status
tagihan "mencerminkan kondisi pembayaran sebenarnya" dan semua notifikasi dicatat.

**Opsi**
1. Cek "sudah diproses?" dengan `SELECT` lalu `UPDATE` di aplikasi. Rawan balapan: dua request paralel sama-sama lolos.
2. Satu `UNIQUE(institution_id, event_id)` di semua baris audit. Sederhana, tetapi event ber-signature palsu
   bisa "memakai" `event_id` lebih dulu dan memblokir event sah yang datang kemudian.
3. Kunci idempotensi di database (`event_key` unik) yang **hanya diisi pada pengiriman pertama yang
   signature-nya valid**, transaksi per event, dan baris tagihan dikunci `FOR UPDATE`.

**Keputusan**
Opsi 3. Alurnya: verifikasi HMAC dari raw body dengan secret institusi (constant-time) → dalam satu transaksi
`INSERT ... ON CONFLICT DO NOTHING` ke `webhook_events.event_key` → bila konflik, catat sebagai `duplicate` dan
balas 200 → bila tidak, kunci tagihan lalu terapkan transisi.
Aturan transisi (`decideTransition`, fungsi murni yang diuji):

| Status sekarang | `payment.success` | `payment.expired` |
|---|---|---|
| `unpaid` | `paid` | `expired` |
| `expired` | `paid` (pembayaran terlambat; uang sudah masuk) | diabaikan |
| `paid` | diabaikan | diabaikan (paid final) |

Jumlah tidak cocok → hasil `anomaly`, status tidak diubah. Nomor tagihan tak dikenal → 200 + dicatat `ignored`.
Signature salah dan institusi tak dikenal → respons **sama** (401), agar kode institusi tidak bisa ditebak.

**Konsekuensi**
- Hasil akhir tidak bergantung urutan atau kecepatan event: `success` selalu menang atas `expired`.
- Tagihan tidak pernah "mundur" dari `paid`.
- Semua notifikasi (sah, duplikat, ditolak, bukan JSON) tercatat dengan raw body untuk audit.
- Tidak ada pemeriksaan timestamp/replay-window: replay event lama aman karena idempotensi, tetapi event
  baru yang tertahan lalu dikirim jauh kemudian tetap diterima. Dicatat sebagai batasan.
- Gateway mendapat 200 untuk kasus yang tidak akan berubah jika diulang (duplikat/diabaikan/anomali),
  dan 500 hanya untuk galat internal, sehingga retry hanya terjadi bila memang berguna.

---

## 2. Kuota kelas: UPDATE atomik bersyarat, bukan "baca lalu tulis"

**Konteks**
"Jumlah peserta kelas tidak boleh melebihi kuota dalam kondisi apa pun." Ratusan mahasiswa membuka KRS
bersamaan, dan satu mahasiswa bisa mengklik dua kali.

**Opsi**
1. `SELECT count(*)` peserta lalu `INSERT` bila masih muat. Balapan klasik: banyak request melihat "masih muat".
2. `SELECT ... FOR UPDATE` pada baris kelas lalu cek di aplikasi. Benar, tetapi menahan kunci lebih lama dan
   logikanya tersebar.
3. Kolom `enrolled_count` yang dinaikkan dengan `UPDATE classes SET enrolled_count = enrolled_count + 1 WHERE id = ? AND enrolled_count < quota`
   dalam transaksi yang sama dengan `INSERT enrollment_items`, ditambah `CHECK (enrolled_count <= quota)`.

**Keputusan**
Opsi 3. Jumlah baris terpengaruh = 0 berarti penuh; melempar galat membatalkan seluruh transaksi
(termasuk `enrollment_items` yang sudah ditambahkan). `UNIQUE(student_id, class_id)` + `ON CONFLICT DO NOTHING`
menangani klik ganda tanpa membuat transaksi ter-abort. Pembatalan menurunkan `enrolled_count` di transaksi yang sama.
`CHECK` constraint adalah jaring pengaman terakhir bila ada kode lain yang salah menulis.

**Konsekuensi**
- Terbukti oleh test paralel: 25 mahasiswa berebut 5 kursi → tepat 5 berhasil, `enrolled_count` = jumlah baris riil.
- `enrolled_count` adalah data turunan yang harus dijaga; hanya service KRS yang boleh mengubahnya
  (dicatat di CLAUDE.md). Admin tidak bisa menurunkan kuota di bawah `enrolled_count`.
- Tidak ada waitlist (di luar cakupan): yang kalah balapan langsung ditolak dengan pesan "kuota penuh".

---

## 3. Isolasi multi-institusi: `institution_id` + FK komposit + Row-Level Security + konteks wajib di service

**Konteks**
Banyak kampus dalam satu database. Kebocoran data antar-kampus adalah risiko terbesar, dan paling mudah
terjadi lewat satu query yang lupa filter. Nomor tagihan harus unik per institusi saja.

**Opsi**
1. Filter `institution_id` secara manual di setiap query tanpa jaring pengaman.
2. Schema/database per kampus. Isolasi kuat, tetapi migrasi dan koneksi berlipat, dan soal menyebut satu database.
3. `institution_id` di semua tabel; relasi lewat **FK komposit** `(institution_id, id)`; semua service menerima
   `Ctx` yang berasal dari sesi (bukan input); API mitra menurunkan institusi dari API key.
4. Opsi 3 **ditambah Row-Level Security Postgres**: aplikasi berjalan sebagai peran non-superuser, dan Postgres
   sendiri menyaring baris berdasarkan konteks tenant per transaksi.

**Keputusan**
Opsi 4 (opsi 3 sudah ada lebih dulu, RLS ditambahkan sebagai lapisan ketiga).
- **FK komposit**: baris A secara fisik tidak bisa menunjuk baris B.
- **Konteks di kode**: query tetap memfilter `institution_id` dari `Ctx`; ID milik institusi lain menghasilkan 404
  (bukan 403, agar keberadaan data tidak bocor).
- **RLS** (`drizzle/0001_rls.sql`): peran `portal_app` (bukan superuser, tanpa `BYPASSRLS`, bukan pemilik tabel,
  hak akses minimal per tabel) dipakai aplikasi. Setiap transaksi memulai dengan
  `set_config('app.institution_id', <uuid>, true)` lewat `withTenant()` (`src/db/tenant.ts`). Kebijakan
  `institution_id = app_current_institution()` berlaku pada `USING` dan `WITH CHECK`, dengan `FORCE ROW LEVEL SECURITY`.
  Tanpa konteks, hasilnya NULL sehingga tidak ada baris yang terlihat atau tertulis (**fail-closed**).
- **Pencarian sebelum tenant diketahui** (login, sesi, webhook, API key, cek email global) tidak membuka tabel,
  melainkan lewat lima fungsi `SECURITY DEFINER` yang sempit dan hanya mengembalikan kolom yang diperlukan.
- **Dua koneksi**: `DATABASE_ADMIN_URL` (pemilik: migrasi, seed, test) dan `DATABASE_URL` (`portal_app`: aplikasi).
  Aplikasi menolak berjalan bila `DATABASE_URL` ternyata superuser/`BYPASSRLS`, dan ESLint melarang kode aplikasi
  mengimpor klien admin.

**Konsekuensi**
- Tiga lapis: kode (`Ctx`), FK komposit, dan RLS. Query yang "lupa filter" tidak bocor: test membuktikan `SELECT`,
  `UPDATE`, dan `DELETE` tanpa `WHERE` hanya menyentuh baris tenant sendiri, dan menulis ke tenant lain ditolak.
- Biaya: semua akses data tenant wajib lewat `withTenant()` (satu transaksi per operasi), dan ada dua koneksi serta
  satu peran database yang harus dikelola. Kata sandi peran tidak ada di repositori: `db:migrate` mengaktifkan
  `LOGIN` dari `APP_DB_PASSWORD`.
- **Yang TIDAK dilindungi RLS**: bila ada SQL injection, penyerang dapat memanggil `set_config` dan berpindah tenant
  (peran aplikasi boleh mengatur variabel itu). Drizzle memakai parameter terikat sehingga risikonya kecil, tetapi
  RLS bukan pengganti validasi input. RLS juga tidak melindungi dari pemilik database.
- Fungsi definer adalah permukaan pengecualian yang harus dijaga: `auth_find_user_by_email` mengembalikan
  `password_hash` (dibutuhkan untuk login), dan cek email global memberi tahu bahwa suatu email sudah dipakai di
  institusi lain (pengecekan itu sudah ada sejak awal karena `users.email` unik global).
- Fungsi definer berjalan sebagai pemilik, jadi pemilik harus superuser atau `BYPASSRLS` (kasus `postgres` di Compose).
- Secret HMAC disimpan di tabel `institutions` (perlu dibaca untuk menghitung HMAC, jadi tidak bisa di-hash). RLS
  mencegah institusi lain membacanya, tetapi enkripsi kolom (AES-GCM dengan kunci dari env) tetap perbaikan berikutnya.

---

## Prioritas dalam 48 jam

Urutan pengerjaan dan alasannya:

1. **Skema + isolasi tenant** (FK komposit, lalu RLS di iterasi berikutnya) lebih dulu, karena semuanya bergantung padanya dan salah di sini mahal.
2. **Webhook (HMAC, idempotensi, audit)** + test. Ini bagian dengan risiko bisnis tertinggi (uang) dan
   yang paling mungkin ditanyakan saat wawancara.
3. **KRS: aturan UKT lunas + kuota** + test paralel. Aturan C1 didefinisikan sekali (`checkEnrollmentAccess`) dan dipakai
   UI serta penegakan server, supaya keduanya tidak bisa berbeda.
4. **UI wajib** (mahasiswa mobile-first, admin keuangan, admin akademik).
5. **Opsional 2 (API mitra)** sebelum **Opsional 1 (import)**, karena soal menyatakan Opsional 2 tetap dinilai
   tanpa Opsional 1. Keduanya selesai dengan test.
6. Dokumen (README, CLAUDE, AI_NOTES, DECISIONS) dan Docker Compose.
7. Iterasi lanjutan: **RLS** (lapisan ketiga isolasi tenant) dan **test e2e Playwright** untuk alur bayar → KRS
   (termasuk ponsel). E2E memakai database dan folder build terpisah agar aman dijalankan berdampingan dengan dev.

**Sengaja tidak dikerjakan:** bentrok jadwal, rate limiting (login dan API mitra), ganti kata sandi,
enkripsi kolom secret. Waitlist, prasyarat, cicilan, rekonsiliasi, dan gateway
sungguhan memang di luar cakupan soal.

## Keputusan kecil lain

- **Cache Components dimatikan** (`next.config.ts`). Scaffold Next 16 mengaktifkannya, tetapi hampir semua halaman
  bergantung pada sesi dan data per-institusi, sehingga yang didapat hanya kewajiban `<Suspense>` tanpa manfaat cache.
- **Mock gateway stateless dengan referensi bertanda tangan**: referensi pembayaran memuat institusi, nomor, dan
  jumlah, ditandatangani HMAC dengan kunci turunan `SESSION_PASSWORD`. Tanpa tanda tangan, halaman mock menjadi
  "mesin tanda tangan" webhook: siapa pun bisa menyusun referensi untuk tagihan mana pun dan melunasinya memakai
  secret institusi (ditemukan lewat tinjauan keamanan, kini ditutup dan diuji). Halaman ini tetap hanya untuk
  demo: jangan aktifkan `MOCK_GATEWAY_ENABLED` di lingkungan nyata. Gateway sungguhan akan menggantikannya lewat
  interface `PaymentGateway` di satu file.
- **Operator kampus** mengelola import dan API key mitra (soal menyebut "operator" untuk import dan "admin" untuk
  API key; disatukan agar tidak menambah role).
- **API key**: acak 256-bit, hanya hash SHA-256 + prefix yang disimpan, tampil sekali, bisa dicabut. SHA-256 cukup
  (bukan bcrypt) karena key bukan kata sandi buatan manusia dan dicek di setiap request.
- **Kata sandi sementara hasil import**: acak 72-bit, di-hash bcrypt cost 8 (cukup untuk entropi setinggi itu,
  dan menjaga waktu import 500 baris tetap singkat), ditampilkan sekali untuk diunduh.
- **Pembayaran ulang** diizinkan untuk tagihan `expired` (membuat charge baru); webhook mencocokkan nomor
  tagihan, bukan referensi charge.
