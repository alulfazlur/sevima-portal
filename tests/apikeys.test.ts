import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { dbAdmin } from "@/db/admin";
import { apiKeys } from "@/db/schema";
import { GET as listGet } from "@/app/api/v1/mahasiswa/route";
import { GET as detailGet } from "@/app/api/v1/mahasiswa/[nim]/route";
import { authenticateApiKey, createApiKey, revokeApiKey, getPartnerData, listApiKeys } from "@/server/apikeys";
import { enrollInClass } from "@/server/krs";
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
  await seedInvoice(a.inst.id, mA.mahasiswa.id, a.sem.id, { nomor: "UKT-1", status: "lunas" });
  await seedInvoice(b.inst.id, mB.mahasiswa.id, b.sem.id, { nomor: "UKT-1", status: "belum_bayar" });
  const opA = await seedUser(a.inst.id, "operator");
  const opB = await seedUser(b.inst.id, "operator");
  return { a, b, mA, mB, opA, opB };
}

const req = (url: string, key?: string, header = "authorization") =>
  new Request(`http://localhost${url}`, {
    headers: key ? { [header]: header === "authorization" ? `Bearer ${key}` : key } : {},
  });

beforeEach(resetDb);

describe("API key mitra", () => {
  it("key ditampilkan sekali; database hanya menyimpan hash dan prefix", async () => {
    const { opA } = await twoCampuses();
    const { key, prefix } = await createApiKey(opA, "Bank Mitra");

    const [row] = await dbAdmin.select().from(apiKeys);
    expect(key.startsWith("mk_")).toBe(true);
    expect(JSON.stringify(row)).not.toContain(key);
    expect(row.keyHash).toMatch(/^[0-9a-f]{64}$/);
    expect(prefix).toBe(key.slice(0, 11));

    // Daftar key tidak pernah memuat key penuh maupun hash.
    const list = await listApiKeys(opA);
    expect(JSON.stringify(list)).not.toContain(key);
    expect(JSON.stringify(list)).not.toContain(row.keyHash);
  });

  it("hanya operator yang boleh membuat dan mencabut key", async () => {
    const { a, mA } = await twoCampuses();
    await expect(createApiKey(mA.ctx, "x1")).rejects.toMatchObject({ status: 403 });
    const keuangan = await seedUser(a.inst.id, "admin_keuangan");
    await expect(createApiKey(keuangan, "x2")).rejects.toMatchObject({ status: 403 });
  });

  it("key yang dicabut langsung ditolak (401)", async () => {
    const { opA } = await twoCampuses();
    const { key, id } = await createApiKey(opA, "Mitra");
    expect((await listGet(req("/api/v1/mahasiswa", key))).status).toBe(200);

    await revokeApiKey(opA, id);

    expect((await listGet(req("/api/v1/mahasiswa", key))).status).toBe(401);
    expect(await authenticateApiKey(key)).toBeNull();
  });

  it("operator institusi lain tidak bisa mencabut key milik institusi ini", async () => {
    const { opA, opB } = await twoCampuses();
    const { id } = await createApiKey(opA, "Mitra A");
    await expect(revokeApiKey(opB, id)).rejects.toMatchObject({ status: 404 });
    const [row] = await dbAdmin.select().from(apiKeys).where(eq(apiKeys.id, id));
    expect(row.revokedAt).toBeNull();
  });

  it("tanpa key, key acak, atau key salah format -> 401", async () => {
    await twoCampuses();
    expect((await listGet(req("/api/v1/mahasiswa"))).status).toBe(401);
    expect((await listGet(req("/api/v1/mahasiswa", "mk_tidak-valid"))).status).toBe(401);
    expect((await listGet(req("/api/v1/mahasiswa", "bukan-key"))).status).toBe(401);
  });

  it("key juga diterima lewat header X-API-Key", async () => {
    const { opA } = await twoCampuses();
    const { key } = await createApiKey(opA, "Mitra");
    expect((await listGet(req("/api/v1/mahasiswa", key, "x-api-key"))).status).toBe(200);
  });
});

describe("API mitra: isolasi dan minimisasi data", () => {
  it("key institusi A hanya melihat data A", async () => {
    const { opA } = await twoCampuses();
    const { key } = await createApiKey(opA, "Mitra A");

    const body = await (await listGet(req("/api/v1/mahasiswa", key))).json();
    expect(body.data.map((m: { nim: string }) => m.nim)).toEqual(["A001"]);
  });

  it("detail mahasiswa institusi lain -> 404 (bukan 403, tidak membocorkan keberadaan)", async () => {
    const { opA } = await twoCampuses();
    const { key } = await createApiKey(opA, "Mitra A");
    const res = await detailGet(req("/api/v1/mahasiswa/B001", key), {
      params: Promise.resolve({ nim: "B001" }),
    } as never);
    expect(res.status).toBe(404);
  });

  it("institusi tidak bisa dipilih lewat parameter query", async () => {
    const { opA, b } = await twoCampuses();
    const { key } = await createApiKey(opA, "Mitra A");
    const res = await listGet(req(`/api/v1/mahasiswa?institusi_id=${b.inst.id}&institusi=ITBH`, key));
    const body = await res.json();
    expect(body.data.map((m: { nim: string }) => m.nim)).toEqual(["A001"]);
  });

  it("tidak membuka data pribadi yang tidak diperlukan", async () => {
    const { opA } = await twoCampuses();
    const { key } = await createApiKey(opA, "Mitra A");
    const raw = JSON.stringify(await (await listGet(req("/api/v1/mahasiswa", key))).json());

    expect(raw).not.toMatch(/email|@test\.local|password|hash|institusi_?id|userId|user_id|jumlah/i);
    const [m] = (JSON.parse(raw) as { data: Record<string, unknown>[] }).data;
    expect(Object.keys(m).sort()).toEqual(["angkatan", "krs", "nama", "nim", "prodi", "semester", "ukt"]);
    expect(Object.keys(m.ukt as object).sort()).toEqual(["nomor", "status"]);
  });

  it("memuat status UKT dan KRS semester berjalan", async () => {
    const { a, opA, mA } = await twoCampuses();
    const k = await seedClass(a.inst.id, a.sem.id, { kode: "MK-1", sks: 3 });
    await enrollInClass(mA.ctx, k.id);
    const { key } = await createApiKey(opA, "Mitra A");

    const { data } = await (await listGet(req("/api/v1/mahasiswa", key))).json();
    expect(data[0].ukt).toEqual({ nomor: "UKT-1", status: "lunas" });
    expect(data[0].krs).toEqual({
      totalSks: 3,
      kelas: [{ kode: "MK-1", mataKuliah: "Mata Kuliah Uji", sks: 3 }],
    });
  });

  it("pagination berbasis cursor tidak melewatkan atau menggandakan data", async () => {
    const a = await seedCampus("UCD");
    for (let i = 1; i <= 7; i++) await seedStudent(a.inst.id, `N${String(i).padStart(3, "0")}`);

    const semua: string[] = [];
    let cursor: string | undefined;
    do {
      const r = await getPartnerData(a.inst.id, { limit: 3, cursor });
      semua.push(...r.data.map((m) => m.nim));
      cursor = r.nextCursor ?? undefined;
    } while (cursor);

    expect(semua).toEqual(["N001", "N002", "N003", "N004", "N005", "N006", "N007"]);
  });

  it("hanya GET yang tersedia (read-only)", async () => {
    const mod = await import("@/app/api/v1/mahasiswa/route");
    expect(Object.keys(mod).sort()).toEqual(["GET"]);
  });
});
