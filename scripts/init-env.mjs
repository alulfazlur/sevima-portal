// Membuat .env dari .env.example dengan nilai acak untuk secret.
// Tidak menimpa .env yang sudah ada.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

if (existsSync(".env")) {
  console.log(".env sudah ada, tidak diubah.");
  process.exit(0);
}

const random = () => randomBytes(32).toString("hex");
const filled = readFileSync(".env.example", "utf8")
  .split("\n")
  .map((line) =>
    /^(SESSION_PASSWORD|HMAC_SECRET_[A-Z0-9_]+)=$/.test(line)
      ? `${line}${random()}`
      : line,
  )
  .join("\n");

writeFileSync(".env", filled, { mode: 0o600 });
console.log(".env dibuat dengan secret acak.");
