import { describe, expect, it } from "vitest";
import { simulatePayment } from "@/app/mock-gateway/pay/[reference]/actions";
import { decodeMockReference, encodeMockReference } from "@/server/gateway";

process.env.SESSION_PASSWORD ??= "x".repeat(40); // test value; the reference key is derived from it

const charge = { institution: "UCD", number: "UKT-1", amount: 5_000_000 };

describe("the mock gateway reference cannot be forged", () => {
  it("a server-made reference can be read back", () => {
    expect(decodeMockReference(encodeMockReference(charge))).toEqual(charge);
  });

  it("an unsigned reference (old format, easy for anyone to craft) is rejected", () => {
    const forged = Buffer.from(JSON.stringify(charge)).toString("base64url");
    expect(decodeMockReference(forged)).toBeNull();
  });

  it("changing the invoice number or amount invalidates the signature", () => {
    const [, sig] = encodeMockReference(charge).split(".");
    const edit = (c: object) => `${Buffer.from(JSON.stringify(c)).toString("base64url")}.${sig}`;
    expect(decodeMockReference(edit({ ...charge, number: "UKT-2" }))).toBeNull();
    expect(decodeMockReference(edit({ ...charge, amount: 1 }))).toBeNull();
    expect(decodeMockReference(edit({ ...charge, institution: "ITBH" }))).toBeNull();
  });

  it("a made-up signature or odd shape is rejected", () => {
    expect(decodeMockReference("a.b")).toBeNull();
    expect(decodeMockReference("a.b.c")).toBeNull();
    expect(decodeMockReference("")).toBeNull();
  });

  it("simulatePayment rejects a forged reference and events outside the list", async () => {
    const forged = Buffer.from(JSON.stringify(charge)).toString("base64url");
    expect(await simulatePayment(forged, "payment.success", false)).toMatchObject({ ok: false });
    expect(await simulatePayment(encodeMockReference(charge), "payment.refund" as never, false)).toMatchObject({
      ok: false,
      error: "Jenis event tidak dikenal.",
    });
  });
});
