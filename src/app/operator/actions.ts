"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { safe, type ActionResult } from "@/lib/action";
import { AppError } from "@/server/core";
import { createApiKey, revokeApiKey } from "@/server/apikeys";
import { readCsvFile, importStudents, type ImportResult } from "@/server/import";

const MAX_BYTES = 1_000_000;

export async function importAction(formData: FormData): Promise<ActionResult<ImportResult>> {
  const { ctx } = await requireUser("operator");
  const r = await safe<ImportResult>(async () => {
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) {
      throw new AppError("empty_file", "Pilih file CSV terlebih dahulu.", 422);
    }
    if (file.size > MAX_BYTES) throw new AppError("file_too_large", "Ukuran file maksimal 1 MB.", 413);

    const rows = await readCsvFile(file.name, Buffer.from(await file.arrayBuffer()));
    const result = await importStudents(ctx, rows);
    return {
      data: result,
      message: `${result.succeeded} dari ${result.total} baris berhasil diimpor.`,
    };
  });
  revalidatePath("/finance");
  return r;
}

export async function createApiKeyAction(
  name: string,
): Promise<ActionResult<{ key: string; prefix: string }>> {
  const { ctx } = await requireUser("operator");
  const r = await safe<{ key: string; prefix: string }>(async () => {
    const { key, prefix } = await createApiKey(ctx, name);
    return { data: { key, prefix }, message: "API key dibuat." };
  });
  revalidatePath("/operator/api-keys");
  return r;
}

export async function revokeApiKeyAction(id: string): Promise<ActionResult> {
  const { ctx } = await requireUser("operator");
  const r = await safe(async () => {
    await revokeApiKey(ctx, z.string().uuid().parse(id));
    return { message: "API key dicabut." };
  });
  revalidatePath("/operator/api-keys");
  return r;
}
