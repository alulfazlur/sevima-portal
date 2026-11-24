import "dotenv/config";

/**
 * Database KHUSUS e2e. Namanya dikunci `sevima_e2e` karena global-setup menjalankan
 * `seed --reset` (TRUNCATE): tidak boleh pernah menunjuk ke database development.
 */
export const E2E_DB = "sevima_e2e";
export const E2E_PORT = Number(process.env.E2E_PORT ?? 3100);
export const E2E_URL = `http://localhost:${E2E_PORT}`;

function requireEnv(nama: string): string {
  const v = process.env[nama];
  if (!v) throw new Error(`${nama} belum diatur. Jalankan \`npm run setup:env\`.`);
  return v;
}

const admin = new URL(requireEnv("DATABASE_ADMIN_URL"));
admin.pathname = `/${E2E_DB}`;

const app = new URL(admin);
app.username = "portal_app";
app.password = requireEnv("APP_DB_PASSWORD");

export const E2E_ADMIN_URL = admin.toString();
export const E2E_APP_URL = app.toString();
/** Koneksi ke server Postgres (database `postgres`) untuk membuat database e2e bila belum ada. */
export const E2E_SERVER_URL = (() => {
  const u = new URL(admin);
  u.pathname = "/postgres";
  return u.toString();
})();
