"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { safe, type ActionResult } from "@/lib/action";
import { createClass, deleteClass, savePeriod, updateClass, type ClassInput } from "@/server/academic";

const id = z.string().uuid();

export async function saveClassAction(
  classId: string | null,
  formData: FormData,
): Promise<ActionResult> {
  const { ctx } = await requireUser("academic_admin");
  const r = await safe(async () => {
    // The real validation lives in the service (classInput); the institution id is
    // never taken from the form.
    const input = Object.fromEntries(formData) as unknown as ClassInput;
    if (classId) await updateClass(ctx, id.parse(classId), input);
    else await createClass(ctx, input);
    return { message: classId ? "Kelas diperbarui." : "Kelas dibuat." };
  });
  revalidatePath("/academic");
  return r;
}

export async function deleteClassAction(classId: string): Promise<ActionResult> {
  const { ctx } = await requireUser("academic_admin");
  const r = await safe(async () => {
    await deleteClass(ctx, id.parse(classId));
    return { message: "Kelas dihapus." };
  });
  revalidatePath("/academic");
  return r;
}

/** Input datetime-local dianggap WIB (UTC+7). */
const parseWibDate = (v: FormDataEntryValue | null) =>
  typeof v === "string" && v ? new Date(`${v}:00+07:00`) : new Date(Number.NaN);

export async function savePeriodAction(formData: FormData): Promise<ActionResult> {
  const { ctx } = await requireUser("academic_admin");
  const r = await safe(async () => {
    await savePeriod(ctx, {
      semesterId: String(formData.get("semesterId")),
      startsAt: parseWibDate(formData.get("mulai")),
      endsAt: parseWibDate(formData.get("selesai")),
    });
    return { message: "Periode KRS disimpan." };
  });
  revalidatePath("/academic", "layout");
  return r;
}
