import { expect, test } from "@playwright/test";
import { kartu, keHalaman, masuk, pastikanTanpaScrollHorizontal } from "./helpers";

// Desktop dan ponsel memakai akun dari institusi berbeda agar tidak berebut data yang sama.
const AKUN = {
  desktop: { email: "mhs2@ucd.test", depan: "Budi", nomor: "UKT-2026-0002", kode: "IF101", nama: "Algoritma dan Pemrograman" },
  mobile: { email: "mhs2@itbh.test", depan: "Fitri", nomor: "UKT-2026-0002", kode: "TK101", nama: "Hidrodinamika Dasar" },
} as const;

test("alur lengkap: belum bayar → KRS terkunci → bayar → webhook → KRS terbuka → ambil → batal", async ({ page }, testInfo) => {
  const a = AKUN[testInfo.project.name as keyof typeof AKUN];
  const navigasi = page.getByRole("navigation", { name: "Navigasi utama" });

  await test.step("masuk dan melihat tagihan UKT yang belum dibayar", async () => {
    await masuk(page, a.email);
    await expect(page.getByRole("heading", { name: `Halo, ${a.depan}.` })).toBeVisible();
    await expect(page.getByText("Belum bayar", { exact: true })).toBeVisible();
    await expect(page.getByText(a.nomor)).toBeVisible();
    await expect(navigasi).toHaveCount(1); // satu navigasi saja yang terlihat di viewport ini
    await pastikanTanpaScrollHorizontal(page);
  });

  await test.step("KRS terkunci dengan alasan yang jelas, semua tombol nonaktif", async () => {
    await keHalaman(page, "Kelas");
    await expect(page.getByText("KRS masih terkunci")).toBeVisible();
    await expect(page.getByText(/UKT semester berjalan belum lunas/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Ambil" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Terkunci" }).first()).toBeDisabled();
    await pastikanTanpaScrollHorizontal(page);
  });

  await test.step("membayar lewat mock gateway; webhook bertanda tangan diproses", async () => {
    await keHalaman(page, "Tagihan");
    await page.getByRole("button", { name: "Bayar sekarang" }).click();
    await expect(page).toHaveURL(/\/mock-gateway\/pay\//);
    await expect(page.getByText(a.nomor)).toBeVisible();
    await page.getByRole("button", { name: "Bayar (payment.success)" }).click();
    await expect(page.getByText("HTTP 200")).toBeVisible();
    await expect(page.getByText(/"hasil":"diproses"/)).toBeVisible();
    await pastikanTanpaScrollHorizontal(page);
  });

  await test.step("kembali ke portal: tagihan lunas", async () => {
    await page.getByRole("link", { name: "Kembali ke portal" }).click();
    await expect(page.getByText("Lunas", { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: /Pilih kelas/ })).toBeVisible();
  });

  await test.step("KRS terbuka: mengambil kelas", async () => {
    await keHalaman(page, "Kelas");
    await expect(page.getByText("KRS masih terkunci")).toHaveCount(0);
    const k = kartu(page, a.kode);
    await expect(k).toContainText(a.nama);
    await k.getByRole("button", { name: "Ambil" }).click();
    await expect(page.getByText("Kelas ditambahkan ke KRS.")).toBeVisible();
    await expect(k.getByText("Ada di KRS Anda")).toBeVisible();
    await pastikanTanpaScrollHorizontal(page);
  });

  await test.step("KRS saya memuat kelas dan total SKS", async () => {
    await keHalaman(page, "KRS saya");
    await expect(kartu(page, a.kode)).toContainText(a.nama);
    await expect(page.getByRole("region", { name: "Total SKS" })).toContainText("3");
    await pastikanTanpaScrollHorizontal(page);
  });

  await test.step("membatalkan kelas: KRS kosong lagi", async () => {
    await kartu(page, a.kode).getByRole("button", { name: "Batalkan" }).click();
    await expect(page.getByText("Kelas dibatalkan dari KRS.")).toBeVisible();
    await expect(page.getByText("KRS Anda masih kosong")).toBeVisible();
    await expect(page.getByRole("region", { name: "Total SKS" })).toContainText("0");
  });
});
