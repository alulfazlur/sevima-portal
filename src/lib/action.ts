import { ZodError } from "zod";
import { AppError } from "@/server/core";

export type ActionResult<T = undefined> =
  | { ok: true; message?: string; data?: T }
  | { ok: false; error: string };

/** Turns a domain/validation error into a result that is safe to show to the user. */
export async function safe<T = undefined>(
  fn: () => Promise<{ message?: string; data?: T } | void>,
): Promise<ActionResult<T>> {
  try {
    const r = await fn();
    return { ok: true, ...(r ?? {}) };
  } catch (e) {
    if (e instanceof AppError) return { ok: false, error: e.message };
    if (e instanceof ZodError) {
      return { ok: false, error: e.issues[0]?.message ?? "Input tidak valid." };
    }
    // Errors thrown by Next's redirect() must be rethrown.
    if (e && typeof e === "object" && "digest" in e) throw e;
    console.error(e);
    return { ok: false, error: "Terjadi kesalahan. Coba lagi." };
  }
}
