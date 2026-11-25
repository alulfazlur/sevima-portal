import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { dbAdmin } from "@/db/admin";
import { addCampus, semesterFor } from "@/db/campus";
import { enrollmentPeriods, institutions, semesters, users } from "@/db/schema";
import { findInstitutionByCode, findUserByEmail } from "@/db/tenant";
import { resetDb } from "./helpers";

beforeEach(resetDb);

const NOW = new Date("2026-11-25T03:00:00Z");

describe("addCampus", () => {
  it("creates the institution, the current semester, an open enrollment period and three staff accounts", async () => {
    const r = await addCampus(dbAdmin, { code: "UNX", name: "Universitas X", domain: "unx.ac.id" }, { now: NOW });

    const [inst] = await dbAdmin.select().from(institutions).where(eq(institutions.code, "UNX"));
    expect(inst.name).toBe("Universitas X");

    const sems = await dbAdmin.select().from(semesters).where(eq(semesters.institutionId, inst.id));
    expect(sems).toHaveLength(1);
    expect(sems[0]).toMatchObject({ code: "2026-GANJIL", name: "Ganjil 2026/2027", isCurrent: true });

    const [period] = await dbAdmin.select().from(enrollmentPeriods).where(eq(enrollmentPeriods.institutionId, inst.id));
    expect(period.startsAt.getTime()).toBeLessThanOrEqual(NOW.getTime());
    expect(period.endsAt.getTime()).toBeGreaterThan(NOW.getTime());

    const staff = await dbAdmin.select().from(users).where(eq(users.institutionId, inst.id));
    expect(staff.map((u) => u.role).sort()).toEqual(["academic_admin", "finance_admin", "operator"]);
    expect(r.accounts.map((a) => a.email).sort()).toEqual([
      "akademik@unx.ac.id",
      "keuangan@unx.ac.id",
      "operator@unx.ac.id",
    ]);
  });

  it("returns passwords that actually log in, and stores only their hash", async () => {
    const r = await addCampus(dbAdmin, { code: "UNX", name: "Universitas X", domain: "unx.ac.id" }, { now: NOW });
    for (const a of r.accounts) {
      const u = await findUserByEmail(a.email);
      expect(u?.password_hash).not.toBe(a.password);
      expect(await bcrypt.compare(a.password, u!.password_hash)).toBe(true);
    }
  });

  it("generates a random HMAC secret by default and stores it for the webhook lookup", async () => {
    const r = await addCampus(dbAdmin, { code: "UNX", name: "Universitas X", domain: "unx.ac.id" }, { now: NOW });
    expect(r.secretGenerated).toBe(true);
    expect(r.hmacSecret).toMatch(/^[0-9a-f]{64}$/);
    expect((await findInstitutionByCode("UNX"))?.hmac_secret).toBe(r.hmacSecret);
  });

  it("uses a provided HMAC secret instead of generating one", async () => {
    const r = await addCampus(
      dbAdmin,
      { code: "UNX", name: "Universitas X", domain: "unx.ac.id" },
      { secret: "secret-dari-penyelenggara-123", now: NOW },
    );
    expect(r.secretGenerated).toBe(false);
    expect((await findInstitutionByCode("UNX"))?.hmac_secret).toBe("secret-dari-penyelenggara-123");
  });

  it("rejects a secret that is too short", async () => {
    await expect(
      addCampus(dbAdmin, { code: "UNX", name: "Universitas X", domain: "unx.ac.id" }, { secret: "pendek" }),
    ).rejects.toThrow(/minimal 16/);
  });

  it("refuses an existing code without touching the existing campus", async () => {
    await addCampus(dbAdmin, { code: "UNX", name: "Universitas X", domain: "unx.ac.id" }, { now: NOW });
    await expect(
      addCampus(dbAdmin, { code: "UNX", name: "Nama lain", domain: "lain.ac.id" }, { now: NOW }),
    ).rejects.toThrow(/sudah ada/);
    const [inst] = await dbAdmin.select().from(institutions).where(eq(institutions.code, "UNX"));
    expect(inst.name).toBe("Universitas X");
  });

  it("refuses staff emails that are already taken (users.email is globally unique) and creates nothing", async () => {
    await addCampus(dbAdmin, { code: "AAA", name: "Kampus A", domain: "bersama.ac.id" }, { now: NOW });
    await expect(
      addCampus(dbAdmin, { code: "BBB", name: "Kampus B", domain: "bersama.ac.id" }, { now: NOW }),
    ).rejects.toThrow(/Email sudah dipakai/);
    expect(await dbAdmin.select().from(institutions).where(eq(institutions.code, "BBB"))).toHaveLength(0);
  });

  it("validates the code and the domain", async () => {
    await expect(addCampus(dbAdmin, { code: "unx", name: "X Kampus", domain: "unx.ac.id" })).rejects.toThrow(/Kode kampus/);
    await expect(addCampus(dbAdmin, { code: "UNX", name: "X Kampus", domain: "bukan domain" })).rejects.toThrow(/Domain/);
    await expect(addCampus(dbAdmin, { code: "UNX", name: "X", domain: "unx.ac.id" })).rejects.toThrow(/Nama kampus/);
  });
});

describe("semesterFor", () => {
  it("picks Ganjil for Jul–Dec and Genap for Jan–Jun", () => {
    expect(semesterFor(new Date("2026-07-01T00:00:00"))).toEqual({ code: "2026-GANJIL", name: "Ganjil 2026/2027" });
    expect(semesterFor(new Date("2026-12-31T00:00:00"))).toEqual({ code: "2026-GANJIL", name: "Ganjil 2026/2027" });
    expect(semesterFor(new Date("2027-03-15T00:00:00"))).toEqual({ code: "2026-GENAP", name: "Genap 2026/2027" });
  });
});
