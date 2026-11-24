import { expect, test } from "@playwright/test";
import { payViaGateway, card, goToPage, signIn, newUser } from "./helpers";

test("quota 1: a stale page cannot grab a seat someone else already took (enforced by the server)", async ({ page, browser }) => {
  // B (mhs4, unpaid) pays then opens the class list: IF106 still shows "Ambil".
  const b = page;
  await signIn(b, "mhs4@ucd.test");
  await payViaGateway(b);
  await b.getByRole("link", { name: "Kembali ke portal" }).click();
  await goToPage(b, "Kelas");
  await expect(card(b, "IF106").getByRole("button", { name: "Ambil" })).toBeEnabled();

  // A (mhs1, already paid) takes the last seat first.
  const a = await newUser(browser);
  await signIn(a.page, "mhs1@ucd.test");
  await goToPage(a.page, "Kelas");
  await card(a.page, "IF106").getByRole("button", { name: "Ambil" }).click();
  await expect(a.page.getByText("Kelas ditambahkan ke KRS.")).toBeVisible();
  await expect(card(a.page, "IF106")).toContainText("Kuota penuh");
  await a.context.close();

  // B still holds the stale page and presses "Ambil": the server refuses, there is no 2nd participant.
  await card(b, "IF106").getByRole("button", { name: "Ambil" }).click();
  await expect(b.getByText("Kuota kelas sudah penuh.")).toBeVisible();

  // After a reload, B sees the real state; other classes can still be taken.
  await b.reload();
  await expect(card(b, "IF106").getByRole("button", { name: "Penuh" })).toBeDisabled();
  await expect(card(b, "IF106")).toContainText("Kuota penuh");
  await expect(card(b, "IF106").getByText("Ada di KRS Anda")).toHaveCount(0);
  await card(b, "IF105").getByRole("button", { name: "Ambil" }).click();
  await expect(b.getByText("Kelas ditambahkan ke KRS.")).toBeVisible();
});
