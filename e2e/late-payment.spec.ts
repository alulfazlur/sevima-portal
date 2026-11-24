import { expect, test } from "@playwright/test";
import { goToPage, signIn } from "./helpers";

test("expired invoice: pay again, duplicate webhook ignored, an expired event does not undo paid", async ({ page }) => {
  await signIn(page, "mhs3@ucd.test");
  await expect(page.getByText("Kedaluwarsa", { exact: true })).toBeVisible();

  await goToPage(page, "Kelas");
  await expect(page.getByText("KRS masih terkunci")).toBeVisible();
  await expect(page.getByText(/Tagihan UKT sudah kedaluwarsa/)).toBeVisible();

  await goToPage(page, "Tagihan");
  await page.getByRole("button", { name: "Buat pembayaran baru" }).click();
  await expect(page).toHaveURL(/\/mock-gateway\/pay\//);

  // Fixed event_id: the second delivery is a duplicate and must not be processed again.
  await page.getByLabel(/event_id tetap/).check();
  const payButton = page.getByRole("button", { name: "Bayar (payment.success)" });
  await payButton.click();
  await expect(page.getByText(/"result":"processed"/)).toBeVisible();
  await payButton.click();
  await expect(page.getByText(/"result":"duplicate"/)).toBeVisible();

  // An expired event that arrives AFTER payment must not downgrade the status.
  await page.getByRole("button", { name: "Kedaluwarsakan (payment.expired)" }).click();
  await expect(page.getByText(/"result":"ignored"/)).toBeVisible();

  await page.getByRole("link", { name: "Kembali ke portal" }).click();
  await expect(page.getByText("Lunas", { exact: true })).toBeVisible();
  await goToPage(page, "Kelas");
  await expect(page.getByText("KRS masih terkunci")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Ambil" }).first()).toBeEnabled();
});
