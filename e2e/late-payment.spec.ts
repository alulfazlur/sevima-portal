import { expect, test } from "@playwright/test";
import { goToPage, signIn } from "./helpers";

test("tagihan kedaluwarsa: bayar ulang, webhook ganda diabaikan, event kedaluwarsa tidak membatalkan lunas", async ({ page }) => {
  await signIn(page, "mhs3@ucd.test");
  await expect(page.getByText("Kedaluwarsa", { exact: true })).toBeVisible();

  await goToPage(page, "Kelas");
  await expect(page.getByText("KRS masih terkunci")).toBeVisible();
  await expect(page.getByText(/Tagihan UKT sudah kedaluwarsa/)).toBeVisible();

  await goToPage(page, "Tagihan");
  await page.getByRole("button", { name: "Buat pembayaran baru" }).click();
  await expect(page).toHaveURL(/\/mock-gateway\/pay\//);

  // event_id tetap: pengiriman kedua adalah duplikat dan tidak boleh diproses lagi.
  await page.getByLabel(/event_id tetap/).check();
  const payButton = page.getByRole("button", { name: "Bayar (payment.success)" });
  await payButton.click();
  await expect(page.getByText(/"result":"processed"/)).toBeVisible();
  await payButton.click();
  await expect(page.getByText(/"result":"duplicate"/)).toBeVisible();

  // Event kedaluwarsa yang datang SETELAH lunas tidak boleh menurunkan status.
  await page.getByRole("button", { name: "Kedaluwarsakan (payment.expired)" }).click();
  await expect(page.getByText(/"result":"ignored"/)).toBeVisible();

  await page.getByRole("link", { name: "Kembali ke portal" }).click();
  await expect(page.getByText("Lunas", { exact: true })).toBeVisible();
  await goToPage(page, "Kelas");
  await expect(page.getByText("KRS masih terkunci")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Ambil" }).first()).toBeEnabled();
});
