import "server-only";
import { getIronSession } from "iron-session";
import { cookies } from "next/headers";

export type SessionData = { userId?: string };

export async function getSession() {
  // cookies() HARUS dipanggil lebih dulu: itu yang menandai halaman sebagai
  // dinamis. Bila validasi env di depan dan SESSION_PASSWORD belum ada saat
  // `next build` (mis. di Docker), build gagal karena halaman dikira statis.
  const store = await cookies();
  const password = process.env.SESSION_PASSWORD;
  if (!password || password.length < 32) {
    throw new Error("SESSION_PASSWORD harus diatur (minimal 32 karakter). Jalankan `npm run setup:env`.");
  }
  return getIronSession<SessionData>(store, {
    password,
    cookieName: "portal_session",
    ttl: 60 * 60 * 8,
    cookieOptions: {
      httpOnly: true,
      sameSite: "lax",
      // Aktifkan COOKIE_SECURE=true di belakang HTTPS.
      secure: process.env.COOKIE_SECURE === "true",
    },
  });
}
