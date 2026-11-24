import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { findUserById } from "@/db/tenant";
import type { Ctx, Role } from "@/server/core";
import { HOME_BY_ROLE } from "./roles";
import { getSession } from "./session";

/**
 * Data Access Layer untuk autentikasi. Institusi pengguna SELALU berasal dari
 * baris users di database (lewat session), tidak pernah dari input klien.
 */
export const getCurrentUser = cache(async () => {
  const session = await getSession();
  if (!session.userId) return null;
  // Tenant belum diketahui sebelum pengguna dikenali, jadi lewat fungsi definer
  // (hanya mengembalikan baris pengguna ini + nama/kode institusinya).
  const u = await findUserById(session.userId);
  if (!u) return null;
  return {
    id: u.id,
    institutionId: u.institution_id,
    name: u.name,
    email: u.email,
    role: u.role,
    institutionName: u.institution_name,
    institutionCode: u.institution_code,
  };
});

export async function requireUser(...roles: Role[]) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (roles.length > 0 && !roles.includes(user.role)) redirect(HOME_BY_ROLE[user.role]);
  const ctx: Ctx = { institutionId: user.institutionId, userId: user.id, role: user.role };
  return { user, ctx };
}
