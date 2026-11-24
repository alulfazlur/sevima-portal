import { expect, test } from "@playwright/test";
import { payViaGateway, card, goToPage, signIn, newUser } from "./helpers";

test("kuota 1: halaman basi tidak bisa merebut kursi yang sudah diambil orang lain (ditegakkan server)", async ({ page, browser }) => {
  // B (mhs4, belum bayar) membayar lalu membuka daftar kelas: IF106 masih tampak "Ambil".
  const b = page;
  await signIn(b, "mhs4@ucd.test");
  await payViaGateway(b);
  await b.getByRole("link", { name: "Kembali ke portal" }).click();
  await goToPage(b, "Kelas");
  await expect(card(b, "IF106").getByRole("button", { name: "Ambil" })).toBeEnabled();

  // A (mhs1, sudah lunas) mengambil kursi terakhir lebih dulu.
  const a = await newUser(browser);
  await signIn(a.page, "mhs1@ucd.test");
  await goToPage(a.page, "Kelas");
  await card(a.page, "IF106").getByRole("button", { name: "Ambil" }).click();
  await expect(a.page.getByText("Kelas ditambahkan ke KRS.")).toBeVisible();
  await expect(card(a.page, "IF106")).toContainText("Kuota penuh");
  await a.context.close();

  // B masih memegang halaman lama dan menekan "Ambil": server menolak, tidak ada peserta ke-2.
  await card(b, "IF106").getByRole("button", { name: "Ambil" }).click();
  await expect(b.getByText("Kuota kelas sudah penuh.")).toBeVisible();

  // Setelah dimuat ulang, B melihat kondisi sebenarnya; kelas lain tetap bisa diambil.
  await b.reload();
  await expect(card(b, "IF106").getByRole("button", { name: "Penuh" })).toBeDisabled();
  await expect(card(b, "IF106")).toContainText("Kuota penuh");
  await expect(card(b, "IF106").getByText("Ada di KRS Anda")).toHaveCount(0);
  await card(b, "IF105").getByRole("button", { name: "Ambil" }).click();
  await expect(b.getByText("Kelas ditambahkan ke KRS.")).toBeVisible();
});
