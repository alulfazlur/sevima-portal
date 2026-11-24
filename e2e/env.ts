import "dotenv/config";

/**
 * Dedicated e2e database. The name is pinned to `sevima_e2e` because global-setup runs
 * `seed --reset` (TRUNCATE): it must never point at the development database.
 */
export const E2E_DB = "sevima_e2e";
export const E2E_PORT = Number(process.env.E2E_PORT ?? 3100);
export const E2E_URL = `http://localhost:${E2E_PORT}`;

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} belum diatur. Jalankan \`npm run setup:env\`.`);
  return v;
}

const admin = new URL(requireEnv("DATABASE_ADMIN_URL"));
admin.pathname = `/${E2E_DB}`;

const app = new URL(admin);
app.username = "portal_app";
app.password = requireEnv("APP_DB_PASSWORD");

export const E2E_ADMIN_URL = admin.toString();
export const E2E_APP_URL = app.toString();
/** Connection to the Postgres server (database `postgres`) used to create the e2e database if missing. */
export const E2E_SERVER_URL = (() => {
  const u = new URL(admin);
  u.pathname = "/postgres";
  return u.toString();
})();
