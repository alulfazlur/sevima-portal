import "server-only";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/db/client";
import { institusi, users } from "@/db/schema";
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
  const [row] = await db
    .select({
      id: users.id,
      institusiId: users.institusiId,
      nama: users.nama,
      email: users.email,
      role: users.role,
      institusiNama: institusi.nama,
      institusiKode: institusi.kode,
    })
    .from(users)
    .innerJoin(institusi, eq(institusi.id, users.institusiId))
    .where(eq(users.id, session.userId));
  return row ?? null;
});

export async function requireUser(...roles: Role[]) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (roles.length > 0 && !roles.includes(user.role)) redirect(HOME_BY_ROLE[user.role]);
  const ctx: Ctx = { institusiId: user.institusiId, userId: user.id, role: user.role };
  return { user, ctx };
}
