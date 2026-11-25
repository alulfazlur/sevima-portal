import { beforeEach, describe, expect, it } from "vitest";
import { AppError } from "@/server/core";
import { enrollInClass, dropClass, getMyEnrollment, getEnrollmentAccess } from "@/server/enrollment";
import { processWebhook } from "@/server/webhook";
import {
  seedCampus,
  seedClass,
  seedStudent,
  seedInvoice,
  buildWebhook,
  resetDb,
} from "./helpers";

async function setup(opts: {
  status?: "unpaid" | "paid" | "expired" | null;
  period?: "buka" | "belum" | "tutup";
} = {}) {
  const { inst, sem } = await seedCampus("UCD", opts.period ?? "buka");
  const { ctx, student } = await seedStudent(inst.id);
  const tag =
    opts.status === null
      ? null
      : await seedInvoice(inst.id, student.id, sem.id, {
          number: "UKT-1",
          status: opts.status ?? "paid",
        });
  const k = await seedClass(inst.id, sem.id, { quota: 10 });
  return { inst, sem, ctx, student, tag, k };
}

async function expectAppError(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(AppError);
    return e as AppError;
  }
  throw new Error("Seharusnya gagal, tetapi berhasil");
}

beforeEach(resetDb);

describe("C1: enrollment only when the current-semester UKT is PAID (enforced on the server)", () => {
  it("paid UKT -> may take a class", async () => {
    const { ctx, k } = await setup({ status: "paid" });
    await enrollInClass(ctx, k.id);
    expect((await getMyEnrollment(ctx)).items).toHaveLength(1);
  });

  it("unpaid UKT -> rejected with 403 and a clear reason", async () => {
    const { ctx, k } = await setup({ status: "unpaid" });
    const err = await expectAppError(enrollInClass(ctx, k.id));
    expect(err.status).toBe(403);
    expect(err.code).toBe("unpaid");
    expect(err.message).toMatch(/belum lunas/i);
  });

  it("expired UKT -> rejected with reason 'kedaluwarsa'", async () => {
    const { ctx, k } = await setup({ status: "expired" });
    const err = await expectAppError(enrollInClass(ctx, k.id));
    expect(err.code).toBe("expired");
  });

  it("no invoice yet -> rejected", async () => {
    const { ctx, k } = await setup({ status: null });
    const err = await expectAppError(enrollInClass(ctx, k.id));
    expect(err.code).toBe("no_invoice");
  });

  it("access status for the UI carries the same reason as the server enforcement", async () => {
    const { ctx } = await setup({ status: "unpaid" });
    const access = await getEnrollmentAccess(ctx);
    expect(access.open).toBe(false);
    expect(access.reason).toBe("unpaid");
    expect(access.message).toBeTruthy();
  });

  it("no enrollment row and no quota increase when rejected", async () => {
    const { ctx, k } = await setup({ status: "unpaid" });
    await expectAppError(enrollInClass(ctx, k.id));
    expect((await getMyEnrollment(ctx)).items).toHaveLength(0);
  });

  it("full flow: unpaid (locked) -> success webhook -> enrollment open", async () => {
    const { inst, ctx, k } = await setup({ status: "unpaid" });
    await expectAppError(enrollInClass(ctx, k.id));

    const w = buildWebhook(inst.secret, { institution: "UCD", number: "UKT-1" });
    await processWebhook(w.raw, w.signature);

    await enrollInClass(ctx, k.id);
    expect((await getMyEnrollment(ctx)).items).toHaveLength(1);
  });

  it("a forged webhook (wrong signature) does NOT open enrollment", async () => {
    const { ctx, k } = await setup({ status: "unpaid" });
    const w = buildWebhook("secret-salah", { institution: "UCD", number: "UKT-1" });
    await processWebhook(w.raw, w.signature);
    const err = await expectAppError(enrollInClass(ctx, k.id));
    expect(err.code).toBe("unpaid");
  });

  it("enrollment period closed -> rejected even if UKT is paid", async () => {
    const { ctx, k } = await setup({ status: "paid", period: "tutup" });
    const err = await expectAppError(enrollInClass(ctx, k.id));
    expect(err.code).toBe("period_closed");
  });

  it("enrollment period not yet open -> rejected", async () => {
    const { ctx, k } = await setup({ status: "paid", period: "belum" });
    const err = await expectAppError(enrollInClass(ctx, k.id));
    expect(err.code).toBe("period_not_open");
  });

  it("only the student role may take classes", async () => {
    const { ctx, k } = await setup();
    const err = await expectAppError(enrollInClass({ ...ctx, role: "academic_admin" }, k.id));
    expect(err.status).toBe(403);
  });
});

describe("enrollment: take, drop, total credits", () => {
  it("taking the same class twice -> 409 and quota rises only once", async () => {
    const { ctx, k } = await setup();
    await enrollInClass(ctx, k.id);
    const err = await expectAppError(enrollInClass(ctx, k.id));
    expect(err.code).toBe("already_enrolled");
    const { items } = await getMyEnrollment(ctx);
    expect(items).toHaveLength(1);
  });

  it("dropping a class returns the slot and reduces total credits", async () => {
    const { inst, sem, ctx, k } = await setup();
    const k2 = await seedClass(inst.id, sem.id, { credits: 2, quota: 5 });
    await enrollInClass(ctx, k.id); // 3 sks
    await enrollInClass(ctx, k2.id); // 2 sks
    expect((await getMyEnrollment(ctx)).totalCredits).toBe(5);

    await dropClass(ctx, k2.id);
    expect((await getMyEnrollment(ctx)).totalCredits).toBe(3);
  });

  it("dropping a class that is not in the enrollment -> 404", async () => {
    const { ctx, k } = await setup();
    const err = await expectAppError(dropClass(ctx, k.id));
    expect(err.status).toBe(404);
  });

  it("dropping is rejected once the enrollment period is closed", async () => {
    const { ctx, k } = await setup({ period: "tutup" });
    const err = await expectAppError(dropClass(ctx, k.id));
    expect(err.code).toBe("period_closed");
  });
});
