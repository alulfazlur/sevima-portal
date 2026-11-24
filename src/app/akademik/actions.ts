"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { safe, type ActionResult } from "@/lib/action";
import { buatKelas, hapusKelas, simpanPeriode, ubahKelas, type KelasInput } from "@/server/akademik";

const id = z.string().uuid();

export async function simpanKelasAction(
  kelasId: string | null,
  formData: FormData,
): Promise<ActionResult> {
  const { ctx } = await requireUser("admin_akademik");
  const r = await safe(async () => {
    // Validasi sebenarnya ada di service (kelasInput); id institusi tidak
    // pernah diambil dari form.
    const input = Object.fromEntries(formData) as unknown as KelasInput;
    if (kelasId) await ubahKelas(ctx, id.parse(kelasId), input);
    else await buatKelas(ctx, input);
    return { message: kelasId ? "Kelas diperbarui." : "Kelas dibuat." };
  });
  revalidatePath("/akademik");
  return r;
}

export async function hapusKelasAction(kelasId: string): Promise<ActionResult> {
  const { ctx } = await requireUser("admin_akademik");
  const r = await safe(async () => {
    await hapusKelas(ctx, id.parse(kelasId));
    return { message: "Kelas dihapus." };
  });
  revalidatePath("/akademik");
  return r;
}

/** Input datetime-local dianggap WIB (UTC+7). */
const wib = (v: FormDataEntryValue | null) =>
  typeof v === "string" && v ? new Date(`${v}:00+07:00`) : new Date(Number.NaN);

export async function simpanPeriodeAction(formData: FormData): Promise<ActionResult> {
  const { ctx } = await requireUser("admin_akademik");
  const r = await safe(async () => {
    await simpanPeriode(ctx, {
      semesterId: String(formData.get("semesterId")),
      mulai: wib(formData.get("mulai")),
      selesai: wib(formData.get("selesai")),
    });
    return { message: "Periode KRS disimpan." };
  });
  revalidatePath("/akademik", "layout");
  return r;
}
