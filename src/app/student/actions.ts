"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { safe, type ActionResult } from "@/lib/action";
import { enrollInClass, dropClass } from "@/server/enrollment";
import { startPayment } from "@/server/invoices";

const id = z.string().uuid();

export async function payTuition(invoiceId: string): Promise<ActionResult> {
  const { ctx } = await requireUser("student");
  const r = await safe<string>(async () => {
    const { paymentUrl } = await startPayment(ctx, id.parse(invoiceId));
    return { data: paymentUrl };
  });
  if (!r.ok) return r;
  redirect(r.data!);
}

export async function enrollInClassAction(classId: string): Promise<ActionResult> {
  const { ctx } = await requireUser("student");
  const r = await safe(async () => {
    await enrollInClass(ctx, id.parse(classId));
    return { message: "Kelas ditambahkan ke KRS." };
  });
  revalidatePath("/student", "layout");
  return r;
}

export async function dropClassAction(classId: string): Promise<ActionResult> {
  const { ctx } = await requireUser("student");
  const r = await safe(async () => {
    await dropClass(ctx, id.parse(classId));
    return { message: "Kelas dibatalkan dari KRS." };
  });
  revalidatePath("/student", "layout");
  return r;
}
