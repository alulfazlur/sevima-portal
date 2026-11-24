# AI_NOTES

> **DRAFT dari AI, harus Anda sunting sebelum dikumpulkan.** Dokumen ini adalah refleksi *Anda* atas pairing dengan AI.
> Bagian bertanda **[ISI]** hanya Anda yang tahu jawabannya dan sengaja dikosongkan. Bagian lain berisi fakta
> dari sesi pengerjaan ini; hapus atau ubah apa pun yang tidak sesuai dengan pengalaman Anda.
> Soal menilai Anda sebagai pengambil keputusan yang bertanggung jawab atas setiap baris kode, jadi pastikan Anda
> bisa menjelaskan semua yang tertulis di sini saat wawancara.

## Bagian yang dikerjakan bersama AI

AI coding assistant (Claude Code) menjadi pengeksekusi; keputusan arah dibuat bersama:
- **Rancangan** (stack, model data, aturan transisi webhook, strategi kuota, urutan prioritas) didiskusikan dulu
  sebelum ada kode. Pemilihan stack (Next.js) dan shadcn/ui adalah keputusan Anda.
- **Implementasi**: skema Drizzle dan migrasi, service bisnis (`src/server/*`), route handler, halaman UI,
  seed, Docker Compose.
- **Test**: seluruh 106 test ditulis bersama AI. Untuk memastikan test benar-benar menjaga aturan, aturan inti
  dirusak sementara (mematikan syarat lunas, guard kuota, idempotensi) dan terbukti ada test yang gagal
  (6, 2, dan 5 test), lalu kode dipulihkan.
- **Dokumen**: README, CLAUDE.md, DECISIONS.md (draf oleh AI).
- **Verifikasi**: AI menjalankan test, build produksi, lint, dan mengirim webhook nyata ke server yang berjalan
  lalu mencocokkan hasilnya dengan isi database.

## Satu contoh saran AI yang saya tolak/koreksi, dan alasannya

**[ISI / PILIH]** Contoh nyata dari sesi ini yang bisa Anda pakai bila memang Anda yang menangkapnya
(pilih satu yang benar-benar Anda alami, atau ganti dengan milik Anda sendiri):

1. *Izin commit.* AI mencoba membuat commit lokal berurutan sendiri karena soal meminta riwayat commit granular.
   Aturan Anda (CLAUDE.md global) melarang commit tanpa perintah eksplisit, dan perintah itu ditolak. Koreksinya:
   AI berhenti dan bertanya, bukan mencari jalan lain. Alasan: Anda yang bertanggung jawab atas riwayat repositori.
2. *Konfigurasi bawaan scaffold.* Scaffold Next 16 menyalakan `cacheComponents`, yang mewajibkan `<Suspense>`
   di setiap pembacaan sesi. Setelah membaca dokumentasi bawaan, AI mematikannya karena hampir semua halaman
   bergantung pada sesi dan data per-institusi (lihat DECISIONS.md).
3. *Bug yang baru ketahuan saat Docker dijalankan.* Build image gagal dengan "SESSION_PASSWORD harus diatur"
   walau `npm run build` lokal lolos. Penyebabnya kode AI: `getSession()` memvalidasi env *sebelum* memanggil
   `cookies()`, sehingga tanpa `.env` Next menganggap halaman statis lalu gagal saat prerender. Test tidak
   menangkapnya karena `.env` selalu ada di mesin pengembang. Diperbaiki dengan memanggil `cookies()` lebih dulu.
4. *Kode sisa.* AI beberapa kali meninggalkan baris tidak berguna (`void variabel;`, impor ganda, ekspor yang
   tidak dipakai). Ditangkap saat ditinjau dan dibuang. Pelajaran: tinjau diff AI, jangan hanya menjalankan test.

## Bagian yang saya kerjakan tanpa AI, dan alasannya

**[ISI]** Hanya Anda yang tahu bagian mana yang Anda tulis atau putuskan sendiri tanpa AI (misalnya menentukan
aturan transisi status, memilih strategi kuota, membaca dan memutuskan isi DECISIONS.md, atau meninjau kode).
Jangan mengisi ini dengan klaim yang tidak benar; bila tidak ada, tulis apa adanya dan jelaskan bagian mana yang
Anda tinjau dan pahami sendiri.

## Kalau mengulang dari awal, apa yang akan saya ubah

Draf (sunting sesuai pendapat Anda):
- Merancang **Row-Level Security** Postgres sejak awal. RLS baru ditambahkan belakangan (sesi terpisah) dan memaksa
  semua service dipindah ke `withTenant()`, plus dua koneksi database dan fungsi `SECURITY DEFINER` untuk login/webhook.
  Mengerjakannya dari awal akan lebih murah.
- Menulis **test e2e** sejak awal, bukan di akhir. E2E (Playwright) baru ditambahkan belakangan; ia langsung membuktikan
  hal yang sebelumnya hanya diuji lewat service (mis. halaman basi yang menekan "Ambil" ditolak server) dan menemukan
  bahwa `getByLabel("Kata sandi")` ambigu dengan region akun demo.
- Menjalankan `docker compose up --build` sejak awal, bukan di akhir. Pada percobaan pertama build gagal
  (lihat contoh 3 di atas) padahal build lokal lolos: bug itu lolos dari test dan dari `npm run build` lokal
  karena `.env` selalu ada di mesin pengembang.
- Meminta dokumentasi payload gateway resmi lebih awal supaya format webhook tidak bergantung pada asumsi.
- Menambah rate limiting untuk login dan API mitra.
