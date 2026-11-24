import bcrypt from "bcryptjs";
import { eq, sql } from "drizzle-orm";
import { dbAdmin as db, adminPool as pool } from "./admin";
import {
  institusi,
  kelas,
  mahasiswa,
  periodeKrs,
  semester,
  tagihan,
  users,
} from "./schema";

const DEMO_PASSWORD = "demo12345";
const HARI = 86_400_000;

type Hari = "senin" | "selasa" | "rabu" | "kamis" | "jumat" | "sabtu";

type Kampus = {
  kode: string;
  nama: string;
  domain: string;
  prodi: [string, string];
  mahasiswa: { nim: string; nama: string; status: "lunas" | "belum_bayar" | "kedaluwarsa" }[];
  kelas: { kode: string; nama: string; sks: number; kuota: number; hari: Hari; mulai: string; selesai: string }[];
};

const KAMPUS: Kampus[] = [
  {
    kode: "UCD",
    nama: "Universitas Cendekia Nusantara",
    domain: "ucd.test",
    prodi: ["Informatika", "Sistem Informasi"],
    mahasiswa: [
      { nim: "2026001", nama: "Aulia Rahma", status: "lunas" },
      { nim: "2026002", nama: "Budi Santoso", status: "belum_bayar" },
      { nim: "2026003", nama: "Citra Dewi", status: "kedaluwarsa" },
      { nim: "2026004", nama: "Dimas Prakoso", status: "belum_bayar" },
    ],
    kelas: [
      { kode: "IF101", nama: "Algoritma dan Pemrograman", sks: 3, kuota: 40, hari: "senin", mulai: "08:00", selesai: "10:30" },
      { kode: "IF102", nama: "Basis Data", sks: 3, kuota: 35, hari: "selasa", mulai: "10:00", selesai: "12:30" },
      { kode: "IF103", nama: "Jaringan Komputer", sks: 3, kuota: 30, hari: "rabu", mulai: "13:00", selesai: "15:30" },
      { kode: "IF104", nama: "Kalkulus II", sks: 4, kuota: 25, hari: "kamis", mulai: "08:00", selesai: "11:00" },
      { kode: "IF105", nama: "Etika Profesi", sks: 2, kuota: 2, hari: "jumat", mulai: "09:00", selesai: "10:40" },
      { kode: "IF106", nama: "Praktikum Basis Data", sks: 1, kuota: 1, hari: "jumat", mulai: "13:00", selesai: "15:00" },
    ],
  },
  {
    kode: "ITBH",
    nama: "Institut Teknologi Bahari",
    domain: "itbh.test",
    prodi: ["Teknik Kelautan", "Teknik Perkapalan"],
    mahasiswa: [
      { nim: "2026001", nama: "Eka Nugraha", status: "lunas" },
      { nim: "2026002", nama: "Fitri Handayani", status: "belum_bayar" },
      { nim: "2026003", nama: "Gilang Mahendra", status: "kedaluwarsa" },
      { nim: "2026004", nama: "Hana Wijaya", status: "belum_bayar" },
    ],
    kelas: [
      { kode: "TK101", nama: "Hidrodinamika Dasar", sks: 3, kuota: 40, hari: "senin", mulai: "08:00", selesai: "10:30" },
      { kode: "TK102", nama: "Struktur Kapal", sks: 3, kuota: 30, hari: "selasa", mulai: "10:00", selesai: "12:30" },
      { kode: "TK103", nama: "Oseanografi Fisik", sks: 3, kuota: 30, hari: "rabu", mulai: "13:00", selesai: "15:30" },
      { kode: "TK104", nama: "Matematika Teknik", sks: 4, kuota: 25, hari: "kamis", mulai: "08:00", selesai: "11:00" },
      { kode: "TK105", nama: "K3 Maritim", sks: 2, kuota: 2, hari: "jumat", mulai: "09:00", selesai: "10:40" },
      { kode: "TK106", nama: "Praktikum Hidrodinamika", sks: 1, kuota: 1, hari: "jumat", mulai: "13:00", selesai: "15:00" },
    ],
  },
];

async function main() {
  if (process.argv.includes("--reset")) {
    await db.execute(sql`
      TRUNCATE webhook_events, krs_item, api_keys, tagihan, kelas, periode_krs,
               mahasiswa, semester, users, institusi RESTART IDENTITY CASCADE
    `);
    console.log("Database dikosongkan (--reset).");
  }

  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const now = Date.now();

  for (const k of KAMPUS) {
    const secret = process.env[`HMAC_SECRET_${k.kode}`];
    if (!secret) {
      throw new Error(`HMAC_SECRET_${k.kode} belum diatur. Jalankan \`npm run setup:env\` atau isi .env.`);
    }

    // Secret selalu disinkronkan dari env, sehingga secret asli dari email
    // cukup ditaruh di .env lalu `npm run db:seed` dijalankan ulang.
    const [inst] = await db
      .insert(institusi)
      .values({ kode: k.kode, nama: k.nama, hmacSecret: secret })
      .onConflictDoUpdate({ target: institusi.kode, set: { hmacSecret: secret } })
      .returning();

    const [sudahAda] = await db
      .select({ id: semester.id })
      .from(semester)
      .where(eq(semester.institusiId, inst.id))
      .limit(1);
    if (sudahAda) {
      console.log(`${k.kode}: data sudah ada, hanya secret HMAC yang disinkronkan.`);
      continue;
    }

    await db
      .insert(semester)
      .values({ institusiId: inst.id, kode: "2025-GENAP", nama: "Genap 2025/2026", isBerjalan: false });
    const [sem] = await db
      .insert(semester)
      .values({ institusiId: inst.id, kode: "2026-GANJIL", nama: "Ganjil 2026/2027", isBerjalan: true })
      .returning();

    await db.insert(periodeKrs).values({
      institusiId: inst.id,
      semesterId: sem.id,
      mulai: new Date(now - 2 * HARI),
      selesai: new Date(now + 30 * HARI),
    });

    const staff = [
      { role: "admin_keuangan", prefix: "keuangan", nama: "Admin Keuangan" },
      { role: "admin_akademik", prefix: "akademik", nama: "Admin Akademik" },
      { role: "operator", prefix: "operator", nama: "Operator Kampus" },
    ] as const;
    await db.insert(users).values(
      staff.map((s) => ({
        institusiId: inst.id,
        role: s.role,
        email: `${s.prefix}@${k.domain}`,
        nama: `${s.nama} ${k.kode}`,
        passwordHash,
      })),
    );

    for (const [i, m] of k.mahasiswa.entries()) {
      const email = `mhs${i + 1}@${k.domain}`;
      const [u] = await db
        .insert(users)
        .values({ institusiId: inst.id, role: "mahasiswa", email, nama: m.nama, passwordHash })
        .returning();
      const [mhs] = await db
        .insert(mahasiswa)
        .values({
          institusiId: inst.id,
          userId: u.id,
          nim: m.nim,
          nama: m.nama,
          email,
          prodi: k.prodi[i % 2],
          angkatan: 2026,
        })
        .returning();
      await db.insert(tagihan).values({
        institusiId: inst.id,
        mahasiswaId: mhs.id,
        semesterId: sem.id,
        // Nomor SAMA di dua institusi: unik hanya di dalam institusi.
        nomor: `UKT-2026-${String(i + 1).padStart(4, "0")}`,
        jumlah: 4_500_000 + i * 500_000,
        status: m.status,
        jatuhTempo: new Date(now + 14 * HARI),
        dibayarPada: m.status === "lunas" ? new Date(now - HARI) : null,
      });
    }

    await db.insert(kelas).values(
      k.kelas.map((c) => ({
        institusiId: inst.id,
        semesterId: sem.id,
        kode: c.kode,
        mataKuliah: c.nama,
        sks: c.sks,
        kuota: c.kuota,
        hari: c.hari,
        jamMulai: c.mulai,
        jamSelesai: c.selesai,
      })),
    );

    console.log(`${k.kode}: seed selesai (${k.mahasiswa.length} mahasiswa, ${k.kelas.length} kelas).`);
  }

  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
