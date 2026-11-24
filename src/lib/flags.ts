/**
 * Demo features (demo accounts on the login page, the mock gateway page) are on by
 * default in development, and in production only when the env var is "true".
 */
export function demoFlag(name: "SHOW_DEMO_ACCOUNTS" | "MOCK_GATEWAY_ENABLED"): boolean {
  const v = process.env[name];
  return v !== undefined ? v === "true" : process.env.NODE_ENV !== "production";
}
