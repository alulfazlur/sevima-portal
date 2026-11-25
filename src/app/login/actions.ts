"use server";

import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { z } from "zod";
import { findUserByEmail } from "@/db/tenant";
import { HOME_BY_ROLE } from "@/lib/roles";
import { getSession } from "@/lib/session";

const schema = z.object({
  email: z.string().trim().toLowerCase().email("Email tidak valid."),
  password: z.string().min(1, "Kata sandi wajib diisi."),
});

// A real hash to compare against when the email is not found: response time is the same
// whether or not the user exists (prevents user enumeration).
const DUMMY_HASH = bcrypt.hashSync("tidak-dipakai", 10);

export async function login(
  _prev: { error?: string } | undefined,
  formData: FormData,
): Promise<{ error?: string }> {
  const parsed = schema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  // Login happens before the tenant is known: through a definer function that looks up only 1 user.
  const user = await findUserByEmail(parsed.data.email);
  const valid = await bcrypt.compare(parsed.data.password, user?.password_hash ?? DUMMY_HASH);
  if (!user || !valid) return { error: "Email atau kata sandi salah." };

  const session = await getSession();
  session.userId = user.id;
  await session.save();
  redirect(HOME_BY_ROLE[user.role]);
}

export async function logout() {
  const session = await getSession();
  session.destroy();
  redirect("/login");
}
