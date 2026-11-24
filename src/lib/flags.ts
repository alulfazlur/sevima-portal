/**
 * Fitur demo (akun demo di halaman login, halaman mock gateway) aktif secara
 * default di development, dan di production hanya bila env-nya "true".
 */
export function demoFlag(name: "SHOW_DEMO_ACCOUNTS" | "MOCK_GATEWAY_ENABLED"): boolean {
  const v = process.env[name];
  return v !== undefined ? v === "true" : process.env.NODE_ENV !== "production";
}
