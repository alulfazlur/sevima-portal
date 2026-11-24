import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { findUserById } from "@/db/tenant";
import type { Ctx, Role } from "@/server/core";
import { HOME_BY_ROLE } from "./roles";
import { getSession } from "./session";

/**
 * Data Access Layer for authentication. The user's institution ALWAYS comes from the
 * users row in the database (through the session), never from client input.
 */
export const getCurrentUser = cache(async () => {
  const session = await getSession();
  if (!session.userId) return null;
  // The tenant is unknown before the user is identified, so go through a definer function
  // (returns only this user's row + their institution's name/code).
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
