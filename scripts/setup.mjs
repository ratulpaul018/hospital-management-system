/* Creates a settings file with strong random secrets.
 *   node scripts/setup.mjs local        trial on one computer with made-up data
 *   node scripts/setup.mjs production   settings for your live Supabase project; fill in the rest by hand
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const mode = process.argv[2];
if (!["local", "production"].includes(mode)) {
  console.error("Use:  node scripts/setup.mjs local   or   node scripts/setup.mjs production");
  process.exit(1);
}
const root = new URL("../", import.meta.url);
const name = mode === "local" ? "supabase/functions/.env" : "supabase/.env.production";
const target = new URL(name, root);
if (existsSync(target)) {
  console.error(`${name} already exists. Keep it: it holds your encryption key.`);
  process.exit(1);
}
const values = {
  DATA_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  N8N_SHARED_SECRET: randomBytes(32).toString("base64url"),
  ...(mode === "local" && {
    APP_ENV: "demo", PUBLIC_URL: "http://localhost:3000", DEMO_PASSWORD: randomBytes(9).toString("base64url"),
    AUTH_ISSUER: "http://127.0.0.1:54321/auth/v1",
    SMTP_HOST: "inbucket", SMTP_PORT: "1025", SMTP_FROM: "clinic@demo.example.com",
  }),
};
const lines = readFileSync(new URL(".env.example", root), "utf8").split(/\r?\n/).map((line) => {
  const key = line.split("=")[0];
  if (!(key in values)) return line;
  const filled = `${key}=${values[key]}`;
  delete values[key];
  return filled;
});
writeFileSync(target, [...lines, ...Object.entries(values).map(([k, v]) => `${k}=${v}`), ""].join("\n"));
console.log(`Wrote ${name}. Keep a safe copy: without DATA_ENCRYPTION_KEY, stored records cannot be read.`);
if (mode === "local") {
  console.log("The password for all demo accounts is the DEMO_PASSWORD line in that file.");
} else {
  console.log("Now fill in PUBLIC_URL and the empty lines you need.");
  console.log("If version 1 already holds records, replace DATA_ENCRYPTION_KEY with the key version 1 used.");
}
