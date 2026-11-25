/**
 * The mock gateway page is on by default in development, and in production only
 * when the env var is "true".
 */
export function demoFlag(name: "MOCK_GATEWAY_ENABLED"): boolean {
  const v = process.env[name];
  return v !== undefined ? v === "true" : process.env.NODE_ENV !== "production";
}

/**
 * Testing tools on the mock payment page (the "expired" simulation and the fixed event_id option).
 * Strictly opt-in: off everywhere unless SHOW_TEST_TOOLS is "true" (e.g. staging, e2e).
 */
export const testToolsEnabled = (): boolean => process.env.SHOW_TEST_TOOLS === "true";
