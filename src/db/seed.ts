import bcrypt from "bcryptjs";
import { eq, sql } from "drizzle-orm";
import { dbAdmin as db, adminPool as pool } from "./admin";
import {
  institutions,
  classes,
  students,
  enrollmentPeriods,
  semesters,
  invoices,
  users,
} from "./schema";

const DEMO_PASSWORD = "demo12345";
const WEEKDAYS = 86_400_000;

type Weekday = "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday";

type Campus = {
  code: string;
  name: string;
  domain: string;
  studyProgram: [string, string];
  student: { studentNumber: string; name: string; status: "paid" | "unpaid" | "expired" }[];
  classes: { code: string; name: string; credits: number; quota: number; weekday: Weekday; startsAt: string; endsAt: string }[];
};

const CAMPUSES: Campus[] = [
  {
    code: "UCD",
    name: "Universitas Cendekia Nusantara",
    domain: "ucd.test",
    studyProgram: ["Informatika", "Sistem Informasi"],
    student: [
      { studentNumber: "2026001", name: "Aulia Rahma", status: "paid" },
      { studentNumber: "2026002", name: "Budi Santoso", status: "unpaid" },
      { studentNumber: "2026003", name: "Citra Dewi", status: "expired" },
      { studentNumber: "2026004", name: "Dimas Prakoso", status: "unpaid" },
    ],
    classes: [
      { code: "IF101", name: "Algoritma dan Pemrograman", credits: 3, quota: 40, weekday: "monday", startsAt: "08:00", endsAt: "10:30" },
      { code: "IF102", name: "Basis Data", credits: 3, quota: 35, weekday: "tuesday", startsAt: "10:00", endsAt: "12:30" },
      { code: "IF103", name: "Jaringan Komputer", credits: 3, quota: 30, weekday: "wednesday", startsAt: "13:00", endsAt: "15:30" },
      { code: "IF104", name: "Kalkulus II", credits: 4, quota: 25, weekday: "thursday", startsAt: "08:00", endsAt: "11:00" },
      { code: "IF105", name: "Etika Profesi", credits: 2, quota: 2, weekday: "friday", startsAt: "09:00", endsAt: "10:40" },
      { code: "IF106", name: "Praktikum Basis Data", credits: 1, quota: 1, weekday: "friday", startsAt: "13:00", endsAt: "15:00" },
    ],
  },
  {
    code: "ITBH",
    name: "Institut Teknologi Bahari",
    domain: "itbh.test",
    studyProgram: ["Teknik Kelautan", "Teknik Perkapalan"],
    student: [
      { studentNumber: "2026001", name: "Eka Nugraha", status: "paid" },
      { studentNumber: "2026002", name: "Fitri Handayani", status: "unpaid" },
      { studentNumber: "2026003", name: "Gilang Mahendra", status: "expired" },
      { studentNumber: "2026004", name: "Hana Wijaya", status: "unpaid" },
    ],
    classes: [
      { code: "TK101", name: "Hidrodinamika Dasar", credits: 3, quota: 40, weekday: "monday", startsAt: "08:00", endsAt: "10:30" },
      { code: "TK102", name: "Struktur Kapal", credits: 3, quota: 30, weekday: "tuesday", startsAt: "10:00", endsAt: "12:30" },
      { code: "TK103", name: "Oseanografi Fisik", credits: 3, quota: 30, weekday: "wednesday", startsAt: "13:00", endsAt: "15:30" },
      { code: "TK104", name: "Matematika Teknik", credits: 4, quota: 25, weekday: "thursday", startsAt: "08:00", endsAt: "11:00" },
      { code: "TK105", name: "K3 Maritim", credits: 2, quota: 2, weekday: "friday", startsAt: "09:00", endsAt: "10:40" },
      { code: "TK106", name: "Praktikum Hidrodinamika", credits: 1, quota: 1, weekday: "friday", startsAt: "13:00", endsAt: "15:00" },
    ],
  },
];

async function main() {
  if (process.argv.includes("--reset")) {
    await db.execute(sql`
      TRUNCATE webhook_events, enrollment_items, api_keys, invoices, classes, enrollment_periods,
               students, semesters, users, institutions RESTART IDENTITY CASCADE
    `);
    console.log("Database dikosongkan (--reset).");
  }

  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const now = Date.now();

  for (const k of CAMPUSES) {
    const secret = process.env[`HMAC_SECRET_${k.code}`];
    if (!secret) {
      throw new Error(`HMAC_SECRET_${k.code} belum diatur. Jalankan \`npm run setup:env\` atau isi .env.`);
    }

    // The secret is always synced from env, so the real secret from an email
    // only needs to go into .env and `npm run db:seed` be run again.
    const [inst] = await db
      .insert(institutions)
      .values({ code: k.code, name: k.name, hmacSecret: secret })
      .onConflictDoUpdate({ target: institutions.code, set: { hmacSecret: secret } })
      .returning();

    const [alreadySeeded] = await db
      .select({ id: semesters.id })
      .from(semesters)
      .where(eq(semesters.institutionId, inst.id))
      .limit(1);
    if (alreadySeeded) {
      console.log(`${k.code}: data sudah ada, hanya secret HMAC yang disinkronkan.`);
      continue;
    }

    await db
      .insert(semesters)
      .values({ institutionId: inst.id, code: "2025-GENAP", name: "Genap 2025/2026", isCurrent: false });
    const [sem] = await db
      .insert(semesters)
      .values({ institutionId: inst.id, code: "2026-GANJIL", name: "Ganjil 2026/2027", isCurrent: true })
      .returning();

    await db.insert(enrollmentPeriods).values({
      institutionId: inst.id,
      semesterId: sem.id,
      startsAt: new Date(now - 2 * WEEKDAYS),
      endsAt: new Date(now + 30 * WEEKDAYS),
    });

    const staff = [
      { role: "finance_admin", prefix: "keuangan", name: "Admin Keuangan" },
      { role: "academic_admin", prefix: "akademik", name: "Admin Akademik" },
      { role: "operator", prefix: "operator", name: "Operator Kampus" },
    ] as const;
    await db.insert(users).values(
      staff.map((s) => ({
        institutionId: inst.id,
        role: s.role,
        email: `${s.prefix}@${k.domain}`,
        name: `${s.name} ${k.code}`,
        passwordHash,
      })),
    );

    for (const [i, m] of k.student.entries()) {
      const email = `mhs${i + 1}@${k.domain}`;
      const [u] = await db
        .insert(users)
        .values({ institutionId: inst.id, role: "student", email, name: m.name, passwordHash })
        .returning();
      const [studentRow] = await db
        .insert(students)
        .values({
          institutionId: inst.id,
          userId: u.id,
          studentNumber: m.studentNumber,
          name: m.name,
          email,
          studyProgram: k.studyProgram[i % 2],
          cohortYear: 2026,
        })
        .returning();
      await db.insert(invoices).values({
        institutionId: inst.id,
        studentId: studentRow.id,
        semesterId: sem.id,
        // SAME number in two institutions: unique only within an institution.
        number: `UKT-2026-${String(i + 1).padStart(4, "0")}`,
        amount: 4_500_000 + i * 500_000,
        status: m.status,
        dueAt: new Date(now + 14 * WEEKDAYS),
        paidAt: m.status === "paid" ? new Date(now - WEEKDAYS) : null,
      });
    }

    await db.insert(classes).values(
      k.classes.map((c) => ({
        institutionId: inst.id,
        semesterId: sem.id,
        code: c.code,
        courseName: c.name,
        credits: c.credits,
        quota: c.quota,
        weekday: c.weekday,
        startTime: c.startsAt,
        endTime: c.endsAt,
      })),
    );

    console.log(`${k.code}: seed selesai (${k.student.length} mahasiswa, ${k.classes.length} kelas).`);
  }

  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
