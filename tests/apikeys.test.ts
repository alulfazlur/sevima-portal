import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { dbAdmin } from "@/db/admin";
import { apiKeys } from "@/db/schema";
import { GET as listGet } from "@/app/api/v1/students/route";
import { GET as detailGet } from "@/app/api/v1/students/[studentNumber]/route";
import { authenticateApiKey, createApiKey, revokeApiKey, getPartnerData, listApiKeys } from "@/server/apikeys";
import { enrollInClass } from "@/server/enrollment";
import {
  seedCampus,
  seedClass,
  seedStudent,
  seedInvoice,
  seedUser,
  resetDb,
} from "./helpers";

async function twoCampuses() {
  const a = await seedCampus("UCD");
  const b = await seedCampus("ITBH");
  const mA = await seedStudent(a.inst.id, "A001");
  const mB = await seedStudent(b.inst.id, "B001");
  await seedInvoice(a.inst.id, mA.student.id, a.sem.id, { number: "UKT-1", status: "paid" });
  await seedInvoice(b.inst.id, mB.student.id, b.sem.id, { number: "UKT-1", status: "unpaid" });
  const opA = await seedUser(a.inst.id, "operator");
  const opB = await seedUser(b.inst.id, "operator");
  return { a, b, mA, mB, opA, opB };
}

const req = (url: string, key?: string, header = "authorization") =>
  new Request(`http://localhost${url}`, {
    headers: key ? { [header]: header === "authorization" ? `Bearer ${key}` : key } : {},
  });

beforeEach(resetDb);

describe("partner API key", () => {
  it("the key is shown once; the database stores only the hash and prefix", async () => {
    const { opA } = await twoCampuses();
    const { key, prefix } = await createApiKey(opA, "Bank Mitra");

    const [row] = await dbAdmin.select().from(apiKeys);
    expect(key.startsWith("mk_")).toBe(true);
    expect(JSON.stringify(row)).not.toContain(key);
    expect(row.keyHash).toMatch(/^[0-9a-f]{64}$/);
    expect(prefix).toBe(key.slice(0, 11));

    // The key list never contains the full key or the hash.
    const list = await listApiKeys(opA);
    expect(JSON.stringify(list)).not.toContain(key);
    expect(JSON.stringify(list)).not.toContain(row.keyHash);
  });

  it("only the operator may create and revoke keys", async () => {
    const { a, mA } = await twoCampuses();
    await expect(createApiKey(mA.ctx, "x1")).rejects.toMatchObject({ status: 403 });
    const finance = await seedUser(a.inst.id, "finance_admin");
    await expect(createApiKey(finance, "x2")).rejects.toMatchObject({ status: 403 });
  });

  it("a revoked key is rejected immediately (401)", async () => {
    const { opA } = await twoCampuses();
    const { key, id } = await createApiKey(opA, "Mitra");
    expect((await listGet(req("/api/v1/students", key))).status).toBe(200);

    await revokeApiKey(opA, id);

    expect((await listGet(req("/api/v1/students", key))).status).toBe(401);
    expect(await authenticateApiKey(key)).toBeNull();
  });

  it("another institution's operator cannot revoke this institution's key", async () => {
    const { opA, opB } = await twoCampuses();
    const { id } = await createApiKey(opA, "Mitra A");
    await expect(revokeApiKey(opB, id)).rejects.toMatchObject({ status: 404 });
    const [row] = await dbAdmin.select().from(apiKeys).where(eq(apiKeys.id, id));
    expect(row.revokedAt).toBeNull();
  });

  it("no key, a random key, or a malformed key -> 401", async () => {
    await twoCampuses();
    expect((await listGet(req("/api/v1/students"))).status).toBe(401);
    expect((await listGet(req("/api/v1/students", "mk_tidak-valid"))).status).toBe(401);
    expect((await listGet(req("/api/v1/students", "bukan-key"))).status).toBe(401);
  });

  it("the key is also accepted via the X-API-Key header", async () => {
    const { opA } = await twoCampuses();
    const { key } = await createApiKey(opA, "Mitra");
    expect((await listGet(req("/api/v1/students", key, "x-api-key"))).status).toBe(200);
  });
});

describe("partner API: isolation and data minimisation", () => {
  it("institution A's key only sees A's data", async () => {
    const { opA } = await twoCampuses();
    const { key } = await createApiKey(opA, "Mitra A");

    const body = await (await listGet(req("/api/v1/students", key))).json();
    expect(body.data.map((m: { studentNumber: string }) => m.studentNumber)).toEqual(["A001"]);
  });

  it("another institution's student detail -> 404 (not 403, does not leak existence)", async () => {
    const { opA } = await twoCampuses();
    const { key } = await createApiKey(opA, "Mitra A");
    const res = await detailGet(req("/api/v1/students/B001", key), {
      params: Promise.resolve({ studentNumber: "B001" }),
    } as never);
    expect(res.status).toBe(404);
  });

  it("the institution cannot be chosen through a query parameter", async () => {
    const { opA, b } = await twoCampuses();
    const { key } = await createApiKey(opA, "Mitra A");
    const res = await listGet(req(`/api/v1/students?institution_id=${b.inst.id}&institution=ITBH`, key));
    const body = await res.json();
    expect(body.data.map((m: { studentNumber: string }) => m.studentNumber)).toEqual(["A001"]);
  });

  it("does not expose personal data that is not needed", async () => {
    const { opA } = await twoCampuses();
    const { key } = await createApiKey(opA, "Mitra A");
    const raw = JSON.stringify(await (await listGet(req("/api/v1/students", key))).json());

    expect(raw).not.toMatch(/email|@test\.local|password|hash|institution_?id|userId|user_id|jumlah/i);
    const [m] = (JSON.parse(raw) as { data: Record<string, unknown>[] }).data;
    expect(Object.keys(m).sort()).toEqual(["cohortYear", "enrollment", "name", "semester", "studentNumber", "studyProgram", "tuition"]);
    expect(Object.keys(m.tuition as object).sort()).toEqual(["number", "status"]);
  });

  it("includes the UKT status and current-semester enrollment", async () => {
    const { a, opA, mA } = await twoCampuses();
    const k = await seedClass(a.inst.id, a.sem.id, { code: "MK-1", credits: 3 });
    await enrollInClass(mA.ctx, k.id);
    const { key } = await createApiKey(opA, "Mitra A");

    const { data } = await (await listGet(req("/api/v1/students", key))).json();
    expect(data[0].tuition).toEqual({ number: "UKT-1", status: "paid" });
    expect(data[0].enrollment).toEqual({
      totalCredits: 3,
      classes: [{ code: "MK-1", courseName: "Mata Kuliah Uji", credits: 3 }],
    });
  });

  it("cursor-based pagination neither skips nor duplicates data", async () => {
    const a = await seedCampus("UCD");
    for (let i = 1; i <= 7; i++) await seedStudent(a.inst.id, `N${String(i).padStart(3, "0")}`);

    const all: string[] = [];
    let cursor: string | undefined;
    do {
      const r = await getPartnerData(a.inst.id, { limit: 3, cursor });
      all.push(...r.data.map((m) => m.studentNumber));
      cursor = r.nextCursor ?? undefined;
    } while (cursor);

    expect(all).toEqual(["N001", "N002", "N003", "N004", "N005", "N006", "N007"]);
  });

  it("only GET is available (read-only)", async () => {
    const mod = await import("@/app/api/v1/students/route");
    expect(Object.keys(mod).sort()).toEqual(["GET"]);
  });
});
