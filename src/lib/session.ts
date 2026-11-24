import "server-only";
import { getIronSession } from "iron-session";
import { cookies } from "next/headers";

export type SessionData = { userId?: string };

export async function getSession() {
  // cookies() MUST be called first: that is what marks the page as
  // dynamic. If env validation comes first and SESSION_PASSWORD is missing during
  // `next build` (e.g. in Docker), the build fails because the page is assumed static.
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
