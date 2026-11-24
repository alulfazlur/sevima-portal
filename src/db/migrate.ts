import { adminPool } from "./admin";
import { jalankanMigrasi } from "./setup";

async function main() {
  await jalankanMigrasi(adminPool);
  await adminPool.end();
  console.log("Migrasi selesai (peran aplikasi portal_app siap).");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
