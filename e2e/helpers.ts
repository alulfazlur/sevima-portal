import { expect, type Browser, type Page } from "@playwright/test";
import { E2E_URL } from "./env";

export const PASSWORD = "demo12345";

/** Sign in through the real login form. */
export async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Kata sandi", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

/** Switch page through the navigation (bottom bar on phones, tabs on desktop). */
export async function goToPage(page: Page, name: "Tagihan" | "Kelas" | "KRS saya") {
  await page
    .getByRole("navigation", { name: "Navigasi utama" })
    .getByRole("link", { name: name })
    .click();
}

/** Class card / enrollment row by class code. */
export const card = (page: Page, code: string) => page.locator("li", { hasText: code });

/** Click "Bayar sekarang" then finish in the mock gateway (fires a signed webhook). */
export async function payViaGateway(page: Page) {
  await page.getByRole("button", { name: /Bayar sekarang|Buat pembayaran baru/ }).click();
  await expect(page).toHaveURL(/\/mock-gateway\/pay\//);
  await page.getByRole("button", { name: "Bayar", exact: true }).click();
  // Without "Opsi pengujian" open, a successful payment sends the user straight back to the portal.
  await expect(page).toHaveURL(/\/student$/);
}

/** A second user with a separate session (browser.newContext does not inherit the project's baseURL). */
export async function newUser(browser: Browser) {
  const context = await browser.newContext({ baseURL: E2E_URL, locale: "id-ID" });
  return { context, page: await context.newPage() };
}

/** The page must not be wider than the screen (important on phones). */
export async function assertNoHorizontalScroll(page: Page) {
  const overflows = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(overflows, "halaman melebar melewati lebar layar").toBe(false);
}
