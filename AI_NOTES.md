# AI_NOTES

Refleksi saya atas bekerja berpasangan dengan AI coding assistant (Claude Code) pada project ini.

## Bagian yang dikerjakan bersama AI

AI menjadi pengeksekusi; arah dan keputusannya saya diskusikan dan putuskan bersama:

- **Rancangan** (stack, model data, aturan transisi webhook, strategi kuota, urutan prioritas) didiskusikan dulu
  sebelum ada kode. Pemilihan Next.js dan shadcn/ui adalah keputusan saya.
- **Implementasi**: skema Drizzle dan migrasi, service bisnis (`src/server/*`), route handler, halaman UI,
  seed, Docker Compose, Row-Level Security, import CSV, API mitra, dan perintah `campus:add` untuk menambah kampus.
- **Test**: seluruh 106 test unit dan 10 skenario e2e ditulis bersama AI. Untuk memastikan test benar-benar
  menjaga aturan, aturan inti dirusak sementara (mematikan syarat lunas, guard kuota, idempotensi) dan terbukti
  ada test yang gagal (6, 2, dan 5 test), lalu kode dipulihkan.
- **Dokumen**: README, CLAUDE.md, DECISIONS.md, dan draf awal dokumen ini.
- **Verifikasi**: AI menjalankan test, build produksi, lint, dan mengirim webhook nyata ke server yang berjalan
  lalu mencocokkan hasilnya dengan isi database.

## Satu contoh saran AI yang saya tolak/koreksi, dan alasannya

Di halaman mock payment gateway, AI awalnya menampilkan tombol berlabel "Bayar (payment.success)" dan kotak
centang "event_id tetap" kepada semua pengguna. Itu berguna untuk menguji webhook, tetapi bukan sesuatu yang perlu
dilihat pengguna biasa, jadi saya menolaknya. Tombol dibuat "Bayar" saja dan langsung mengembalikan pengguna ke
portal, sedangkan alat uji dipindah ke bagian "Opsi pengujian" yang hanya tampil bila `SHOW_TEST_TOOLS=true`
(menyala di branch `staging`, mati di `develop`). Saya sempat mengusulkan membedakannya per branch; AI menyarankan
variabel lingkungan karena kode yang berbeda antar-branch berisiko terbawa ke produksi, dan saya menyetujuinya.
Server action juga menolak opsi itu saat flag mati, sehingga menyembunyikan tombol bukan satu-satunya penjagaan.

## Bagian yang saya kerjakan tanpa AI, dan alasannya

Hampir tidak ada bagian yang saya tulis sendiri tanpa AI. Sejak awal saya bekerja berpasangan dengan AI, dan setiap
keputusan penting (stack, model data, aturan webhook, strategi kuota, urutan prioritas) saya diskusikan bersama AI
sebelum ada kode. Yang saya pegang sendiri adalah arah dan penilaiannya: saya menentukan stack, menolak atau
mengoreksi hasil yang tidak sesuai, dan memastikan saya bisa menjelaskan setiap baris yang masuk ke repositori.
Bagian yang paling saya pahami adalah penataan antarmuka (layout dan interaksi UI); ke depan di sanalah saya ingin
menulis dan menyempurnakan lebih banyak sendiri, dengan AI sebagai peninjau, bukan penulis pertama.

## Kalau mengulang dari awal, apa yang akan saya ubah

- **Merancang Row-Level Security Postgres sejak awal.** RLS baru ditambahkan belakangan dan memaksa semua service
  dipindah ke `withTenant()`, plus dua koneksi database dan fungsi `SECURITY DEFINER` untuk login dan webhook.
  Mengerjakannya dari awal akan lebih murah.
- **Menulis test e2e dan menjalankan `docker compose up --build` sejak awal**, bukan di akhir. Pada percobaan pertama
  build image gagal (`SESSION_PASSWORD harus diatur`) padahal build lokal lolos: `getSession()` memvalidasi env
  sebelum memanggil `cookies()`, sehingga tanpa `.env` Next menganggap halaman statis. Test dan build lokal tidak
  menangkapnya karena `.env` selalu ada di mesin pengembang. E2E juga langsung membuktikan hal yang sebelumnya hanya
  diuji lewat service, misalnya halaman basi yang menekan "Ambil" ditolak server.
- **Membaca soal dengan teliti dan membuat daftar periksa persyaratan di awal.** Salah tafsir arah pengiriman secret
  HMAC (lihat di atas) bisa dicegah dengan membaca ulang bagian "Mohon sediakan" dan pengumpulan sebelum menulis dokumen.
- **Menambah rate limiting** untuk login dan API mitra. Saya sengaja menundanya demi bagian wajib, tetapi
  seharusnya sudah ada.
