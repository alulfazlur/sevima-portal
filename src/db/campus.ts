import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { dbAdmin } from "./admin";
import { enrollmentPeriods, institutions, semesters, users } from "./schema";

type AdminDb = typeof dbAdmin;

const campusInput = z.object({
  code: z
    .string()
    .regex(/^[A-Z][A-Z0-9]{1,15}$/, "Kode kampus harus 2–16 karakter: huruf besar atau angka, diawali huruf."),
  name: z.string().trim().min(2, "Nama kampus minimal 2 karakter.").max(120, "Nama kampus maksimal 120 karakter."),
  domain: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/, "Domain email tidak valid (contoh: unx.ac.id)."),
});

export type NewCampus = z.input<typeof campusInput>;

const STAFF = [
  { role: "finance_admin", prefix: "keuangan", label: "Admin Keuangan" },
  { role: "academic_admin", prefix: "akademik", label: "Admin Akademik" },
  { role: "operator", prefix: "operator", label: "Operator Kampus" },
] as const;

/** Indonesian academic calendar: Jul–Dec is the odd (Ganjil) semester, Jan–Jun the even (Genap) one. */
export function semesterFor(now: Date) {
  const y = now.getFullYear();
  return now.getMonth() >= 6
    ? { code: `${y}-GANJIL`, name: `Ganjil ${y}/${y + 1}` }
    : { code: `${y - 1}-GENAP`, name: `Genap ${y - 1}/${y}` };
}

/**
 * Onboards one campus: the institution, its current semester, an open enrollment period and the three
 * staff accounts (random passwords, returned once). Students and classes come later through the app
 * (CSV import by the operator, classes by the academic admin). Runs as the owner (bypasses RLS), so it is
 * only for CLI/tests, never for application code.
 *
 * `secret` is the institution's HMAC webhook secret; a random one is generated when it is not given.
 */
export async function addCampus(db: AdminDb, raw: NewCampus, opts: { secret?: string; now?: Date } = {}) {
  const parsed = campusInput.safeParse(raw);
  if (!parsed.success) throw new Error(parsed.error.issues[0].message);
  const v = parsed.data;
  const now = opts.now ?? new Date();

  if (opts.secret !== undefined && opts.secret.length < 16) {
    throw new Error("Secret HMAC minimal 16 karakter.");
  }
  const hmacSecret = opts.secret ?? randomBytes(32).toString("hex");

  const [existing] = await db.select({ id: institutions.id }).from(institutions).where(eq(institutions.code, v.code));
  if (existing) throw new Error(`Kampus dengan kode ${v.code} sudah ada.`);

  const emails = STAFF.map((s) => `${s.prefix}@${v.domain}`);
  const taken = await db.select({ email: users.email }).from(users).where(inArray(users.email, emails));
  if (taken.length > 0) {
    throw new Error(`Email sudah dipakai: ${taken.map((t) => t.email).join(", ")}. Gunakan --domain yang lain.`);
  }

  const accounts = await Promise.all(
    STAFF.map(async (s) => {
      const password = randomBytes(9).toString("base64url"); // 72 random bits
      return { ...s, email: `${s.prefix}@${v.domain}`, password, hash: await bcrypt.hash(password, 10) };
    }),
  );

  const semester = semesterFor(now);
  const day = 86_400_000;

  const institution = await db.transaction(async (tx) => {
    const [inst] = await tx
      .insert(institutions)
      .values({ code: v.code, name: v.name, hmacSecret })
      .returning({ id: institutions.id, code: institutions.code, name: institutions.name });

    const [sem] = await tx
      .insert(semesters)
      .values({ institutionId: inst.id, ...semester, isCurrent: true })
      .returning({ id: semesters.id });

    await tx.insert(enrollmentPeriods).values({
      institutionId: inst.id,
      semesterId: sem.id,
      startsAt: now,
      endsAt: new Date(now.getTime() + 30 * day),
    });

    await tx.insert(users).values(
      accounts.map((a) => ({
        institutionId: inst.id,
        role: a.role,
        email: a.email,
        name: `${a.label} ${v.code}`,
        passwordHash: a.hash,
      })),
    );
    return inst;
  });

  return {
    institution,
    semester,
    hmacSecret,
    secretGenerated: opts.secret === undefined,
    accounts: accounts.map(({ role, label, email, password }) => ({ role, label, email, password })),
  };
}
