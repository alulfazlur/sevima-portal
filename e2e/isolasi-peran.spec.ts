import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test.describe("isolasi antar-institusi", () => {
  test("admin keuangan UCD hanya melihat mahasiswa UCD", async ({ page }) => {
    await signIn(page, "keuangan@ucd.test");
    await expect(page).toHaveURL(/\/keuangan/);
    await expect(page.getByText("Aulia Rahma")).toBeVisible();
    await expect(page.getByText("Eka Nugraha")).toHaveCount(0);

    // Mencari nama mahasiswa institusi lain tidak menemukan apa pun.
    await page.getByLabel("Cari tagihan").fill("Eka");
    await page.getByLabel("Cari tagihan").press("Enter");
    await expect(page).toHaveURL(/q=Eka/);
    await expect(page.getByText("Tidak ada tagihan yang cocok dengan filter ini.")).toBeVisible();
  });

  test("admin keuangan ITBH hanya melihat mahasiswa ITBH (kebalikannya)", async ({ page }) => {
    await signIn(page, "keuangan@itbh.test");
    await expect(page.getByText("Eka Nugraha")).toBeVisible();
    await expect(page.getByText("Aulia Rahma")).toHaveCount(0);
  });

  test("API mitra: key milik satu institusi hanya membaca data institusi itu", async ({ page }) => {
    await signIn(page, "operator@ucd.test");
    await page.getByRole("navigation", { name: "Navigasi utama" }).getByRole("link", { name: "API mitra" }).click();
    await page.getByLabel("Nama mitra").fill("Bank Uji");
    await page.getByRole("button", { name: "Buat API key" }).click();

    const key = (await page.locator("code").filter({ hasText: /^mk_/ }).textContent())!.trim();
    expect(key).toMatch(/^mk_/);

    const ok = await page.request.get("/api/v1/mahasiswa", { headers: { Authorization: `Bearer ${key}` } });
    expect(ok.status()).toBe(200);
    const body = await ok.json();
    const nama = body.data.map((d: { nama: string }) => d.nama);
    expect(nama).toContain("Aulia Rahma");
    expect(nama).not.toContain("Eka Nugraha");
    expect(JSON.stringify(body)).not.toMatch(/email|@ucd\.test/i); // data pribadi tidak ikut keluar

    // Sesi login (cookie) bukan kredensial API: tanpa key tetap 401.
    expect((await page.request.get("/api/v1/mahasiswa")).status()).toBe(401);
  });
});

test.describe("akses per role", () => {
  test("tanpa login diarahkan ke login; role yang salah diarahkan ke beranda rolenya", async ({ page }) => {
    await page.goto("/mahasiswa");
    await expect(page).toHaveURL(/\/login/);

    await signIn(page, "mhs1@ucd.test");
    for (const terlarang of ["/keuangan", "/akademik", "/operator"]) {
      await page.goto(terlarang);
      await expect(page, terlarang).toHaveURL(/\/mahasiswa$/);
    }
  });

  test("kata sandi salah ditolak dengan pesan umum", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email", { exact: true }).fill("mhs1@ucd.test");
    await page.getByLabel("Kata sandi", { exact: true }).fill("salah-total");
    await page.getByRole("button", { name: "Masuk" }).click();
    await expect(page.getByText("Email atau kata sandi salah.")).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });
});
