"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { safe, type ActionResult } from "@/lib/action";
import { ambilKelas, batalKelas } from "@/server/krs";
import { mulaiPembayaran } from "@/server/tagihan";

const id = z.string().uuid();

export async function bayarUkt(tagihanId: string): Promise<ActionResult> {
  const { ctx } = await requireUser("mahasiswa");
  const r = await safe<string>(async () => {
    const { paymentUrl } = await mulaiPembayaran(ctx, id.parse(tagihanId));
    return { data: paymentUrl };
  });
  if (!r.ok) return r;
  redirect(r.data!);
}

export async function ambilKelasAction(kelasId: string): Promise<ActionResult> {
  const { ctx } = await requireUser("mahasiswa");
  const r = await safe(async () => {
    await ambilKelas(ctx, id.parse(kelasId));
    return { message: "Kelas ditambahkan ke KRS." };
  });
  revalidatePath("/mahasiswa", "layout");
  return r;
}

export async function batalKelasAction(kelasId: string): Promise<ActionResult> {
  const { ctx } = await requireUser("mahasiswa");
  const r = await safe(async () => {
    await batalKelas(ctx, id.parse(kelasId));
    return { message: "Kelas dibatalkan dari KRS." };
  });
  revalidatePath("/mahasiswa", "layout");
  return r;
}
