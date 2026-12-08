// Writes mobile/.env.local with the production server URL and API token so the APK connects without setup.
// Token source: ../.secrets/auth-token.txt (gitignored). URL: API_URL env var or the default below.
// The output file is gitignored (.env*.local). Usage: npm run env
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const tokenFile = resolve(here, "../../.secrets/auth-token.txt");
const url = (process.env.API_URL ?? "https://pa-worker.example.workers.dev").trim();
if (!existsSync(tokenFile)) {
  console.error(`missing ${tokenFile} — create the API token first (see docs/notes/surreal-gate.md)`);
  process.exit(1);
}
const token = readFileSync(tokenFile, "utf8").trim();
writeFileSync(resolve(here, "../.env.local"), `EXPO_PUBLIC_API_URL=${url}\nEXPO_PUBLIC_API_TOKEN=${token}\n`);
console.log(`wrote mobile/.env.local (url ${url}, token ${token.length} chars)`);
