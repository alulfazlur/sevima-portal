import { parseArgs } from "node:util";
import { adminPool, dbAdmin } from "./admin";
import { addCampus } from "./campus";

const HELP = `Pemakaian:
  npm run campus:add -- --code UNX --name "Universitas X" [--domain unx.ac.id]

  --code    kode kampus: 2–16 karakter, huruf besar/angka, diawali huruf (dipakai di webhook)
  --name    nama kampus
  --domain  domain email akun staf (bawaan: <kode huruf kecil>.test)

Bila env HMAC_SECRET_<KODE> sudah diisi, nilainya dipakai sebagai secret webhook kampus;
jika tidak, secret acak dibuat dan ditampilkan sekali.`;

async function main() {
  const { values } = parseArgs({
    options: {
      code: { type: "string" },
      name: { type: "string" },
      domain: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });

  if (values.help || !values.code || !values.name) {
    console.log(HELP);
    process.exitCode = values.help ? 0 : 1;
    return;
  }

  const result = await addCampus(
    dbAdmin,
    { code: values.code, name: values.name, domain: values.domain ?? `${values.code.toLowerCase()}.test` },
    { secret: process.env[`HMAC_SECRET_${values.code}`] || undefined },
  );

  console.log(`Kampus ${result.institution.code} (${result.institution.name}) dibuat.`);
  console.log(`Semester berjalan: ${result.semester.name}. Periode KRS dibuka 30 hari dari sekarang.\n`);
  console.log("Akun staf (kata sandi hanya ditampilkan SEKALI, catat sekarang):");
  for (const a of result.accounts) console.log(`  ${a.label.padEnd(16)} ${a.email.padEnd(32)} ${a.password}`);

  console.log("");
  if (result.secretGenerated) {
    console.log(`Secret HMAC webhook (tampil sekali): ${result.hmacSecret}`);
    console.log(`Berikan ke penyedia gateway. Untuk mock gateway/CLI lokal, tambahkan juga ke .env dan docker-compose.yml:`);
    console.log(`  HMAC_SECRET_${result.institution.code}=<secret di atas>`);
  } else {
    console.log(`Secret HMAC webhook: memakai nilai HMAC_SECRET_${result.institution.code} dari env.`);
  }
  console.log("\nLangkah berikutnya: operator mengimpor mahasiswa (CSV), admin akademik membuat kelas.");
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => adminPool.end());
