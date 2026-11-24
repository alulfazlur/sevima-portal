import "server-only";
import { getIronSession } from "iron-session";
import { cookies } from "next/headers";

export type SessionData = { userId?: string };

export async function getSession() {
  const password = process.env.SESSION_PASSWORD;
  if (!password || password.length < 32) {
    throw new Error("SESSION_PASSWORD harus diatur (minimal 32 karakter). Jalankan `npm run setup:env`.");
  }
  return getIronSession<SessionData>(await cookies(), {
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
