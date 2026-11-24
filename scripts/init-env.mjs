// Creates or UPGRADES .env from .env.example. Never prints secret values.
//
//  - .env does not exist : it is created, with random secrets.
//  - .env already exists : new variables from .env.example are added, and an old DATABASE_URL that still
//    uses the superuser is moved to DATABASE_ADMIN_URL and replaced by the `portal_app` role URL
//    (so Row-Level Security applies). Existing values are not overwritten.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const random = () => randomBytes(32).toString("hex");
const SECRET_KEY = /^(SESSION_PASSWORD|APP_DB_PASSWORD|HMAC_SECRET_[A-Z0-9_]+)$/;

const parse = (text) => {
  const out = {};
  for (const l of text.split("\n")) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(l);
    if (m) out[m[1]] = m[2];
  }
  return out;
};

function setKey(text, key, value) {
  const re = new RegExp(`^${key}=.*$`, "m");
  return re.test(text) ? text.replace(re, () => `${key}=${value}`) : `${text.replace(/\n*$/, "\n")}${key}=${value}\n`;
}

const example = readFileSync(".env.example", "utf8");
const exampleVars = parse(example);
const baru = !existsSync(".env");
let text = baru ? example : readFileSync(".env", "utf8");
let current = parse(text);
const diubah = [];

for (const [key, def] of Object.entries(exampleVars)) {
  if (current[key] === undefined || (current[key] === "" && SECRET_KEY.test(key))) {
    text = setKey(text, key, SECRET_KEY.test(key) ? random() : def);
    diubah.push(key);
  }
}
current = parse(text);

// The application role's password goes into DATABASE_URL.
const pw = current.APP_DB_PASSWORD;
if (current.DATABASE_URL?.includes("<APP_DB_PASSWORD>")) {
  text = setKey(text, "DATABASE_URL", current.DATABASE_URL.replace("<APP_DB_PASSWORD>", pw));
  diubah.push("DATABASE_URL");
}
current = parse(text);

// Upgrade an old .env: a DATABASE_URL using another role (e.g. postgres) would bypass RLS.
try {
  const u = new URL(current.DATABASE_URL);
  if (u.username !== "portal_app") {
    if (!parse(readFileSync(".env", "utf8")).DATABASE_ADMIN_URL && !baru) {
      text = setKey(text, "DATABASE_ADMIN_URL", current.DATABASE_URL);
    }
    u.username = "portal_app";
    u.password = pw;
    text = setKey(text, "DATABASE_URL", u.toString());
    diubah.push("DATABASE_URL (dialihkan ke peran portal_app)", "DATABASE_ADMIN_URL");
  }
} catch {
  // Empty/invalid DATABASE_URL: left alone; the application will give a clear error message.
}

if (!baru && diubah.length === 0) {
  console.log(".env sudah lengkap, tidak diubah.");
} else {
  writeFileSync(".env", text, { mode: 0o600 });
  console.log(baru ? ".env dibuat dengan secret acak." : `.env diperbarui: ${[...new Set(diubah)].join(", ")}`);
}
