import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test.describe("isolasi antar-institusi", () => {
  test("the UCD finance admin only sees UCD students", async ({ page }) => {
    await signIn(page, "keuangan@ucd.test");
    await expect(page).toHaveURL(/\/finance/);
    await expect(page.getByText("Aulia Rahma")).toBeVisible();
    await expect(page.getByText("Eka Nugraha")).toHaveCount(0);

    // Searching for another institution's student name finds nothing.
    await page.getByLabel("Cari tagihan").fill("Eka");
    await page.getByLabel("Cari tagihan").press("Enter");
    await expect(page).toHaveURL(/q=Eka/);
    await expect(page.getByText("Tidak ada tagihan yang cocok dengan filter ini.")).toBeVisible();
  });

  test("the ITBH finance admin only sees ITBH students (the reverse)", async ({ page }) => {
    await signIn(page, "keuangan@itbh.test");
    await expect(page.getByText("Eka Nugraha")).toBeVisible();
    await expect(page.getByText("Aulia Rahma")).toHaveCount(0);
  });

  test("partner API: one institution's key only reads that institution's data", async ({ page }) => {
    await signIn(page, "operator@ucd.test");
    await page.getByRole("navigation", { name: "Navigasi utama" }).getByRole("link", { name: "API mitra" }).click();
    await page.getByLabel("Nama mitra").fill("Bank Uji");
    await page.getByRole("button", { name: "Buat API key" }).click();

    const key = (await page.locator("code").filter({ hasText: /^mk_/ }).textContent())!.trim();
    expect(key).toMatch(/^mk_/);

    const ok = await page.request.get("/api/v1/students", { headers: { Authorization: `Bearer ${key}` } });
    expect(ok.status()).toBe(200);
    const body = await ok.json();
    const name = body.data.map((d: { name: string }) => d.name);
    expect(name).toContain("Aulia Rahma");
    expect(name).not.toContain("Eka Nugraha");
    expect(JSON.stringify(body)).not.toMatch(/email|@ucd\.test/i); // personal data does not leak out

    // A login session (cookie) is not an API credential: without a key it is still 401.
    expect((await page.request.get("/api/v1/students")).status()).toBe(401);
  });
});

test.describe("akses per role", () => {
  test("without login you are sent to login; the wrong role is sent to its own home", async ({ page }) => {
    await page.goto("/student");
    await expect(page).toHaveURL(/\/login/);

    await signIn(page, "mhs1@ucd.test");
    for (const forbidden of ["/finance", "/academic", "/operator"]) {
      await page.goto(forbidden);
      await expect(page, forbidden).toHaveURL(/\/student$/);
    }
  });

  test("a wrong password is rejected with a generic message", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email", { exact: true }).fill("mhs1@ucd.test");
    await page.getByLabel("Kata sandi", { exact: true }).fill("salah-total");
    await page.getByRole("button", { name: "Masuk" }).click();
    await expect(page.getByText("Email atau kata sandi salah.")).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });
});
