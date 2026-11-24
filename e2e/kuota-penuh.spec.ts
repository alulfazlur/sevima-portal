import { expect, test } from "@playwright/test";
import { bayarLewatGateway, kartu, keHalaman, masuk, penggunaBaru } from "./helpers";

test("kuota 1: halaman basi tidak bisa merebut kursi yang sudah diambil orang lain (ditegakkan server)", async ({ page, browser }) => {
  // B (mhs4, belum bayar) membayar lalu membuka daftar kelas: IF106 masih tampak "Ambil".
  const b = page;
  await masuk(b, "mhs4@ucd.test");
  await bayarLewatGateway(b);
  await b.getByRole("link", { name: "Kembali ke portal" }).click();
  await keHalaman(b, "Kelas");
  await expect(kartu(b, "IF106").getByRole("button", { name: "Ambil" })).toBeEnabled();

  // A (mhs1, sudah lunas) mengambil kursi terakhir lebih dulu.
  const a = await penggunaBaru(browser);
  await masuk(a.page, "mhs1@ucd.test");
  await keHalaman(a.page, "Kelas");
  await kartu(a.page, "IF106").getByRole("button", { name: "Ambil" }).click();
  await expect(a.page.getByText("Kelas ditambahkan ke KRS.")).toBeVisible();
  await expect(kartu(a.page, "IF106")).toContainText("Kuota penuh");
  await a.context.close();

  // B masih memegang halaman lama dan menekan "Ambil": server menolak, tidak ada peserta ke-2.
  await kartu(b, "IF106").getByRole("button", { name: "Ambil" }).click();
  await expect(b.getByText("Kuota kelas sudah penuh.")).toBeVisible();

  // Setelah dimuat ulang, B melihat kondisi sebenarnya; kelas lain tetap bisa diambil.
  await b.reload();
  await expect(kartu(b, "IF106").getByRole("button", { name: "Penuh" })).toBeDisabled();
  await expect(kartu(b, "IF106")).toContainText("Kuota penuh");
  await expect(kartu(b, "IF106").getByText("Ada di KRS Anda")).toHaveCount(0);
  await kartu(b, "IF105").getByRole("button", { name: "Ambil" }).click();
  await expect(b.getByText("Kelas ditambahkan ke KRS.")).toBeVisible();
});
