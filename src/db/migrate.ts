import { adminPool } from "./admin";
import { runMigrations } from "./setup";

async function main() {
  await runMigrations(adminPool);
  await adminPool.end();
  console.log("Migrasi selesai (peran aplikasi portal_app siap).");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
