/**
 * The mock gateway page is on by default in development, and in production only
 * when the env var is "true".
 */
export function demoFlag(name: "MOCK_GATEWAY_ENABLED"): boolean {
  const v = process.env[name];
  return v !== undefined ? v === "true" : process.env.NODE_ENV !== "production";
}
