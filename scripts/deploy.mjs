/* Packs the backend into one small file and deploys it to your Supabase project.
 *   npm run deploy -- YOUR-PROJECT-REF            needs "npx supabase login" once
 *   npm run deploy -- --build-only                only creates the file, in supabase/.deploy
 * Packing is needed: with all its libraries unpacked the function is about 58 MB, and Supabase accepts 20 MB at most.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const target = process.argv[2];
if (!target || (target !== "--build-only" && !/^[a-z]{20}$/.test(target))) {
  console.error("Use:  npm run deploy -- YOUR-PROJECT-REF\nIt is the 20 letters in your project's address: https://YOUR-PROJECT-REF.supabase.co");
  process.exit(1);
}
process.chdir(fileURLToPath(new URL("../", import.meta.url)));
// Started through Node.js itself: on Windows, npx cannot start Deno through its shortcut.
const run = (program, ...args) => {
  const r = spawnSync(process.execPath, [program, ...args], { stdio: "inherit" });
  if (r.status !== 0) process.exit(r.status ?? 1);
};
const DENO = "node_modules/deno/bin.cjs", SUPABASE = "node_modules/supabase/dist/supabase.js";

const out = "supabase/.deploy/supabase", source = "supabase/functions/api", file = `${out}/functions/api/packed.js`;
rmSync("supabase/.deploy", { recursive: true, force: true });
mkdirSync(`${out}/functions/api`, { recursive: true });
run(DENO, "bundle", "--quiet", "--config", `${source}/deno.json`, "--minify", "--platform", "deno", "-o", file, `${source}/index.ts`);
// The libraries expect these Node.js names to exist everywhere; separate npm packages get them automatically, one packed file does not.
writeFileSync(file, `import{Buffer}from"node:buffer";import process from"node:process";import{setTimeout,clearTimeout,setInterval,clearInterval,setImmediate,clearImmediate}from"node:timers";const global=globalThis;\n${readFileSync(file, "utf8")}`);
writeFileSync(`${out}/functions/api/index.ts`, 'import "./packed.js";\n');
writeFileSync(`${out}/functions/api/deno.json`, "{}\n");
writeFileSync(`${out}/config.jsonc`, JSON.stringify({ project_id: "hospital-management", functions: { api: { verify_jwt: false } } }, null, 2));
console.log(`Packed the backend: ${(statSync(file).size / 1e6).toFixed(1)} MB`);

if (target !== "--build-only") {
  // --no-verify-jwt: visitors, n8n and the scheduler also call the function, and it checks every token and secret itself.
  run(SUPABASE, "functions", "deploy", "api", "--no-verify-jwt", "--use-api", "--yes", `--remote=${target}`, "--workdir", "supabase/.deploy");
}
