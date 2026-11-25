import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { goToPage, signIn, newUser } from "./helpers";

test("operator imports the sample CSV; imported students can log in and stay locked until UKT is paid", async ({ page, browser }) => {
  await signIn(page, "operator@ucd.test");
  await page.locator("input[type=file]").setInputFiles("public/samples/import-students.csv");
  await page.getByRole("button", { name: "Validasi dan impor" }).click();

  // 11 rows: 5 valid ones go in, 6 problem rows are reported with the reason.
  await expect(page.getByText("5 dari 11 baris berhasil diimpor.")).toBeVisible();
  await expect(page.getByText("nim: sudah terdaftar di institusi ini.")).toBeVisible();
  await expect(page.getByText("email: Format email tidak valid.")).toBeVisible();
  await expect(page.locator("tbody tr")).toHaveCount(6);

  // The temporary passwords are only available through that one-time download.
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: /Unduh kredensial/ }).click(),
  ]);
  const csv = readFileSync((await download.path())!, "utf8");
  const m = /"2026101","[^"]*","([^"]*)","([^"]*)"/.exec(csv);
  expect(m, "baris kredensial NIM 2026101").not.toBeNull();
  const [, email, password] = m!;

  const studentSession = await newUser(browser);
  const p2 = studentSession.page;
  await signIn(p2, email, password);
  await expect(p2.getByText("Rp 4.500.000")).toBeVisible();
  await expect(p2.getByText("Belum bayar", { exact: true })).toBeVisible();
  await goToPage(p2, "Kelas");
  await expect(p2.getByText("KRS masih terkunci")).toBeVisible();
  await studentSession.context.close();
});
