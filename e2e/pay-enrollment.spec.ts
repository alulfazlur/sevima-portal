import { expect, test } from "@playwright/test";
import { card, goToPage, signIn, assertNoHorizontalScroll } from "./helpers";

// Desktop and mobile use accounts from different institutions so they do not fight over the same data.
const ACCOUNTS = {
  desktop: { email: "mhs2@ucd.test", firstName: "Budi", number: "UKT-2026-0002", code: "IF101", name: "Algoritma dan Pemrograman" },
  mobile: { email: "mhs2@itbh.test", firstName: "Fitri", number: "UKT-2026-0002", code: "TK101", name: "Hidrodinamika Dasar" },
} as const;

test("full flow: unpaid → enrollment locked → pay → webhook → enrollment open → take → drop", async ({ page }, testInfo) => {
  const a = ACCOUNTS[testInfo.project.name as keyof typeof ACCOUNTS];
  const navigation = page.getByRole("navigation", { name: "Navigasi utama" });

  await test.step("sign in and see the unpaid UKT invoice", async () => {
    await signIn(page, a.email);
    await expect(page.getByRole("heading", { name: `Halo, ${a.firstName}.` })).toBeVisible();
    await expect(page.getByText("Belum bayar", { exact: true })).toBeVisible();
    await expect(page.getByText(a.number)).toBeVisible();
    await expect(navigation).toHaveCount(1); // only one navigation is visible in this viewport
    await assertNoHorizontalScroll(page);
  });

  await test.step("enrollment locked with a clear reason, all buttons disabled", async () => {
    await goToPage(page, "Kelas");
    await expect(page.getByText("KRS masih terkunci")).toBeVisible();
    await expect(page.getByText(/UKT semester berjalan belum lunas/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Ambil" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Terkunci" }).first()).toBeDisabled();
    await assertNoHorizontalScroll(page);
  });

  await test.step("pay through the mock gateway; the signed webhook is processed", async () => {
    await goToPage(page, "Tagihan");
    await page.getByRole("button", { name: "Bayar sekarang" }).click();
    await expect(page).toHaveURL(/\/mock-gateway\/pay\//);
    await expect(page.getByText(a.number)).toBeVisible();
    // Open the testing options so the technical webhook result stays visible (no redirect).
    await page.getByText("Opsi pengujian").click();
    await page.getByRole("button", { name: "Bayar", exact: true }).click();
    await expect(page.getByText("HTTP 200")).toBeVisible();
    await expect(page.getByText(/"result":"processed"/)).toBeVisible();
    await assertNoHorizontalScroll(page);
  });

  await test.step("back to the portal: invoice paid", async () => {
    await page.getByRole("link", { name: "Kembali ke portal" }).click();
    await expect(page.getByText("Lunas", { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: /Pilih kelas/ })).toBeVisible();
  });

  await test.step("enrollment open: take a class", async () => {
    await goToPage(page, "Kelas");
    await expect(page.getByText("KRS masih terkunci")).toHaveCount(0);
    const k = card(page, a.code);
    await expect(k).toContainText(a.name);
    await k.getByRole("button", { name: "Ambil" }).click();
    await expect(page.getByText("Kelas ditambahkan ke KRS.")).toBeVisible();
    await expect(k.getByText("Ada di KRS Anda")).toBeVisible();
    await assertNoHorizontalScroll(page);
  });

  await test.step("my enrollment lists the class and total credits", async () => {
    await goToPage(page, "KRS saya");
    await expect(card(page, a.code)).toContainText(a.name);
    await expect(page.getByRole("region", { name: "Total SKS" })).toContainText("3");
    await assertNoHorizontalScroll(page);
  });

  await test.step("drop the class: enrollment empty again", async () => {
    await card(page, a.code).getByRole("button", { name: "Batalkan" }).click();
    await expect(page.getByText("Kelas dibatalkan dari KRS.")).toBeVisible();
    await expect(page.getByText("KRS Anda masih kosong")).toBeVisible();
    await expect(page.getByRole("region", { name: "Total SKS" })).toContainText("0");
  });
});
