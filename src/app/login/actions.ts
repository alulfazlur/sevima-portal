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

// Hash asli untuk dibandingkan saat email tidak ditemukan: waktu respons sama
// baik user ada maupun tidak (mencegah user enumeration).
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

  // Login terjadi sebelum tenant diketahui: lewat fungsi definer yang hanya mencari 1 pengguna.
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
