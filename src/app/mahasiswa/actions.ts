"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { safe, type ActionResult } from "@/lib/action";
import { enrollInClass, dropClass } from "@/server/krs";
import { startPayment } from "@/server/tagihan";

const id = z.string().uuid();

export async function payTuition(tagihanId: string): Promise<ActionResult> {
  const { ctx } = await requireUser("mahasiswa");
  const r = await safe<string>(async () => {
    const { paymentUrl } = await startPayment(ctx, id.parse(tagihanId));
    return { data: paymentUrl };
  });
  if (!r.ok) return r;
  redirect(r.data!);
}

export async function enrollInClassAction(kelasId: string): Promise<ActionResult> {
  const { ctx } = await requireUser("mahasiswa");
  const r = await safe(async () => {
    await enrollInClass(ctx, id.parse(kelasId));
    return { message: "Kelas ditambahkan ke KRS." };
  });
  revalidatePath("/mahasiswa", "layout");
  return r;
}

export async function dropClassAction(kelasId: string): Promise<ActionResult> {
  const { ctx } = await requireUser("mahasiswa");
  const r = await safe(async () => {
    await dropClass(ctx, id.parse(kelasId));
    return { message: "Kelas dibatalkan dari KRS." };
  });
  revalidatePath("/mahasiswa", "layout");
  return r;
}
