"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { safe, type ActionResult } from "@/lib/action";
import { createClass, deleteClass, savePeriod, updateClass, type KelasInput } from "@/server/akademik";

const id = z.string().uuid();

export async function saveClassAction(
  kelasId: string | null,
  formData: FormData,
): Promise<ActionResult> {
  const { ctx } = await requireUser("admin_akademik");
  const r = await safe(async () => {
    // Validasi sebenarnya ada di service (kelasInput); id institusi tidak
    // pernah diambil dari form.
    const input = Object.fromEntries(formData) as unknown as KelasInput;
    if (kelasId) await updateClass(ctx, id.parse(kelasId), input);
    else await createClass(ctx, input);
    return { message: kelasId ? "Kelas diperbarui." : "Kelas dibuat." };
  });
  revalidatePath("/akademik");
  return r;
}

export async function deleteClassAction(kelasId: string): Promise<ActionResult> {
  const { ctx } = await requireUser("admin_akademik");
  const r = await safe(async () => {
    await deleteClass(ctx, id.parse(kelasId));
    return { message: "Kelas dihapus." };
  });
  revalidatePath("/akademik");
  return r;
}

/** Input datetime-local dianggap WIB (UTC+7). */
const parseWibDate = (v: FormDataEntryValue | null) =>
  typeof v === "string" && v ? new Date(`${v}:00+07:00`) : new Date(Number.NaN);

export async function savePeriodAction(formData: FormData): Promise<ActionResult> {
  const { ctx } = await requireUser("admin_akademik");
  const r = await safe(async () => {
    await savePeriod(ctx, {
      semesterId: String(formData.get("semesterId")),
      mulai: parseWibDate(formData.get("mulai")),
      selesai: parseWibDate(formData.get("selesai")),
    });
    return { message: "Periode KRS disimpan." };
  });
  revalidatePath("/akademik", "layout");
  return r;
}
