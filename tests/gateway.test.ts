import { describe, expect, it } from "vitest";
import { simulatePayment } from "@/app/mock-gateway/pay/[reference]/actions";
import { decodeMockReference, encodeMockReference } from "@/server/gateway";

process.env.SESSION_PASSWORD ??= "x".repeat(40); // nilai uji; kunci referensi diturunkan darinya

const charge = { institution: "UCD", number: "UKT-1", amount: 5_000_000 };

describe("referensi mock gateway tidak bisa dipalsukan", () => {
  it("referensi buatan server bisa dibaca kembali", () => {
    expect(decodeMockReference(encodeMockReference(charge))).toEqual(charge);
  });

  it("referensi tanpa tanda tangan (format lama, mudah disusun siapa pun) ditolak", () => {
    const forged = Buffer.from(JSON.stringify(charge)).toString("base64url");
    expect(decodeMockReference(forged)).toBeNull();
  });

  it("mengubah nomor tagihan atau jumlah membatalkan tanda tangan", () => {
    const [, sig] = encodeMockReference(charge).split(".");
    const edit = (c: object) => `${Buffer.from(JSON.stringify(c)).toString("base64url")}.${sig}`;
    expect(decodeMockReference(edit({ ...charge, number: "UKT-2" }))).toBeNull();
    expect(decodeMockReference(edit({ ...charge, amount: 1 }))).toBeNull();
    expect(decodeMockReference(edit({ ...charge, institution: "ITBH" }))).toBeNull();
  });

  it("tanda tangan asal-asalan atau bentuk aneh ditolak", () => {
    expect(decodeMockReference("a.b")).toBeNull();
    expect(decodeMockReference("a.b.c")).toBeNull();
    expect(decodeMockReference("")).toBeNull();
  });

  it("simulatePayment menolak referensi palsu dan event di luar daftar", async () => {
    const forged = Buffer.from(JSON.stringify(charge)).toString("base64url");
    expect(await simulatePayment(forged, "payment.success", false)).toMatchObject({ ok: false });
    expect(await simulatePayment(encodeMockReference(charge), "payment.refund" as never, false)).toMatchObject({
      ok: false,
      error: "Jenis event tidak dikenal.",
    });
  });
});
