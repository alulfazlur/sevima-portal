import { expect, type Browser, type Page } from "@playwright/test";
import { E2E_URL } from "./env";

export const PASSWORD = "demo12345";

/** Masuk lewat formulir login sungguhan. */
export async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Kata sandi", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

/** Pindah halaman lewat navigasi (bilah bawah di ponsel, tab di desktop). */
export async function goToPage(page: Page, name: "Tagihan" | "Kelas" | "KRS saya") {
  await page
    .getByRole("navigation", { name: "Navigasi utama" })
    .getByRole("link", { name: name })
    .click();
}

/** Kartu kelas/baris KRS berdasarkan kode kelas. */
export const card = (page: Page, code: string) => page.locator("li", { hasText: code });

/** Klik "Bayar sekarang" lalu selesaikan di mock gateway (menembak webhook bertanda tangan). */
export async function payViaGateway(page: Page) {
  await page.getByRole("button", { name: /Bayar sekarang|Buat pembayaran baru/ }).click();
  await expect(page).toHaveURL(/\/mock-gateway\/pay\//);
  await page.getByRole("button", { name: "Bayar (payment.success)" }).click();
  await expect(page.getByText("HTTP 200")).toBeVisible();
}

/** Pengguna kedua dengan sesi terpisah (browser.newContext tidak mewarisi baseURL proyek). */
export async function newUser(browser: Browser) {
  const context = await browser.newContext({ baseURL: E2E_URL, locale: "id-ID" });
  return { context, page: await context.newPage() };
}

/** Halaman tidak boleh melebar melewati layar (penting di ponsel). */
export async function assertNoHorizontalScroll(page: Page) {
  const overflows = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(overflows, "halaman melebar melewati lebar layar").toBe(false);
}
